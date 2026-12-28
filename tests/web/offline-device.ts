import type { QueryClient } from "@tanstack/react-query"
import { vi } from "vitest"

import { app } from "../../apps/api/src/app"
import type { UpdateProfileRequest } from "../../contracts/auth"
import type { WaterLog, WaterTodayResponse } from "../../contracts/water"
import type { MeasurementLookup } from "../../contracts/measurements"
import { createTestEnv, TEST_ORIGIN } from "../api/test-env"

export const TODAY = "2026-06-12"

const NOON = `${TODAY}T12:00:00.000Z`

/** What becomes of a request: `failed-after` answers 500 for a change that was applied, and `closed-*` closes the app while it is out. */
export type Network =
  | "answered"
  | "closed-after"
  | "closed-before"
  | "failed-after"
  | "lost-after"
  | "lost-before"

export type Action =
  | { date: string; kind: "delete" }
  | { date: string; kind: "save"; weightKg: number }
  /** A negative amount removes water, at most what the day shows. */
  | { amountMl: number; kind: "drink" }
  /** Undoes the last drink, as its toast offers. */
  | { kind: "undo" }
  | { kind: "setting"; update: UpdateProfileRequest }

/** An action and its own requests. Never closed mid-way, since a direct write cut that way queues nothing. */
export type Write = {
  action: Action
  networks?: Exclude<Network, "closed-after" | "closed-before">[]
}

/** One request, with a write the user may make while it is out. */
export type RequestPlan = { meanwhile?: Write; network: Network }

type Request = {
  answer: (response: Response) => void
  init: RequestInit
  lose: (error: unknown) => void
  path: string
}

/** What survives closing the app: one map per IndexedDB store. */
const disk = new Map<string, Map<string, unknown>>()

function storeOf(name = "default") {
  const store = disk.get(name) ?? new Map<string, unknown>()

  disk.set(name, store)

  return store
}

vi.mock("idb-keyval", () => ({
  clear: async (name?: string) => storeOf(name).clear(),
  createStore: (name: string) => name,
  del: async (key: string, name?: string) => {
    storeOf(name).delete(key)
  },
  entries: async (name?: string) => structuredClone([...storeOf(name)]),
  get: async (key: string, name?: string) =>
    structuredClone(storeOf(name).get(key)),
  set: async (key: string, value: unknown, name?: string) => {
    storeOf(name).set(key, structuredClone(value))
  },
}))

// Requests here never overlap, so the test database's latency would only slow them.
vi.mock("node:timers/promises", () => ({ setTimeout: async () => undefined }))

/** Loads the app's modules again, since the queues live in module variables that a closed app loses. */
async function loadApp() {
  vi.resetModules()

  const [
    reactQuery,
    client,
    auth,
    session,
    keys,
    persist,
    measurements,
    writes,
    outboxStore,
    overlay,
    profile,
    water,
    waterStore,
    waterQueue,
  ] = await Promise.all([
    import("@tanstack/react-query"),
    import("../../apps/web/src/api/query-client"),
    import("../../apps/web/src/api/auth"),
    import("../../apps/web/src/hooks/use-session"),
    import("../../apps/web/src/api/query-keys"),
    import("../../apps/web/src/api/persist"),
    import("../../apps/web/src/api/measurements"),
    import("../../apps/web/src/api/measurement-writes"),
    import("../../apps/web/src/api/outbox-store"),
    import("../../apps/web/src/lib/outbox-overlay"),
    import("../../apps/web/src/api/profile-queue-store"),
    import("../../apps/web/src/api/water"),
    import("../../apps/web/src/api/water-queue-store"),
    import("../../apps/web/src/lib/water-queue"),
  ])

  return {
    ...reactQuery,
    ...client,
    ...auth,
    ...session,
    ...keys,
    ...persist,
    ...measurements,
    ...writes,
    ...outboxStore,
    ...overlay,
    ...profile,
    ...water,
    ...waterStore,
    ...waterQueue,
  }
}

const noAnswer = () => new TypeError("Failed to fetch")

/** Runs everything that waits on promises alone. */
const flushPromises = () =>
  new Promise<void>((resolve) => setImmediate(resolve))

/**
 * The web app's real queues on one device, over the real API and database.
 * Requests are served one at a time in the order they were made, so a scenario always runs the same way.
 */
export async function createDevice({
  prepareServer,
  stored: left = {},
}: {
  prepareServer?: (server: ReturnType<typeof createTestEnv>) => void
  /** What an earlier build left in each IndexedDB store, by key. */
  stored?: Record<string, Record<string, unknown>>
} = {}) {
  disk.clear()

  for (const [store, values] of Object.entries(left)) {
    disk.set(store, new Map(Object.entries(values)))
  }

  vi.setSystemTime(new Date(NOON))

  const server = createTestEnv()
  const cookie = server.signIn("ana")
  const connection = { onLine: true }
  let drinks = 0
  let lastDrink: WaterLog | null = null
  /** What the user last asked for: each date's weight (null for no record), the drinks kept and the settings. */
  const intended = {
    drinks: new Map<string, number>(),
    settings: {} as UpdateProfileRequest,
    weights: new Map<string, number | null>(),
  }
  let plans: RequestPlan[] = []
  let waiting: Request[] = []
  let web: Awaited<ReturnType<typeof loadApp>>
  let queryClient: QueryClient
  let closed = false

  // The account already has the device's zone, so opening the app never changes it.
  server.sqlite
    .prepare("UPDATE users SET time_zone = ?, height_cm = 170")
    .run(Intl.DateTimeFormat().resolvedOptions().timeZone)
  prepareServer?.(server)

  /** Every request and action happens a second after the last, as `updatedAt` tells two saves apart. */
  const passTime = () => vi.setSystemTime(Date.now() + 1000)

  function send(path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers)

    headers.set("cookie", cookie)
    headers.set("origin", TEST_ORIGIN)
    passTime()

    return app.request(path, { ...init, headers }, server.env)
  }

  vi.stubGlobal("navigator", connection)
  vi.stubGlobal("fetch", (path: string, init: RequestInit = {}) =>
    connection.onLine
      ? new Promise<Response>((resolve, reject) => {
          waiting.push({ answer: resolve, init, lose: reject, path })
        })
      : Promise.reject(noAnswer()),
  )

  async function serve({ answer, init, lose, path }: Request) {
    const { meanwhile, network } = plans.shift() ?? { network: "answered" }

    if (meanwhile) {
      await write(meanwhile)
    }

    if (network === "lost-before") {
      lose(noAnswer())

      return
    }

    if (network !== "closed-before") {
      const response = await send(path, init)
      const body = await response.text()

      if (network === "lost-after") {
        lose(noAnswer())

        return
      }

      if (network !== "closed-after") {
        const failed = network === "failed-after"

        answer({
          json: async () => (failed ? null : JSON.parse(body)),
          ok: response.ok && !failed,
          status: failed ? 500 : response.status,
        } as Response)

        return
      }
    }

    closed = true
    waiting = []
  }

  /** Serves requests until the app makes no more. */
  async function settle() {
    await flushPromises()

    for (let next = waiting.shift(); next; next = waiting.shift()) {
      await serve(next)
      await flushPromises()
    }
  }

  /** Runs `work` until the app is idle; true when it threw. Closing the app cuts the work short and starts no more. */
  async function run(work: () => Promise<unknown>) {
    let threw = false

    if (closed) {
      return threw
    }

    work().catch(() => {
      threw = true
    })
    await settle()

    return threw
  }

  const lookupQuery = (date: string) => ({
    queryFn: () => web.getMeasurementByDate(date),
    queryKey: web.queryKeys.measurementByDate(date),
  })

  /** Shows a screen that reads `query` while `work` runs. */
  async function withScreen(
    query: { queryFn: () => Promise<unknown>; queryKey: readonly unknown[] },
    work: () => Promise<unknown> = async () => undefined,
  ) {
    const close = new web.QueryObserver(queryClient, query).subscribe(
      () => undefined,
    )

    await settle()

    const threw = await run(work)

    close()

    return threw
  }

  const cached = <T>(queryKey: readonly unknown[]) =>
    queryClient.getQueryData<T>(queryKey)

  const waterQuery = () => ({
    queryFn: web.getWaterToday,
    queryKey: web.queryKeys.waterToday(TODAY),
  })

  /** What the screens show for what the user changed. */
  function shown() {
    const user = cached<Record<string, unknown>>(web.queryKeys.sessionUser)

    return {
      settings: Object.fromEntries(
        Object.keys(intended.settings).map((field) => [field, user?.[field]]),
      ),
      waterMl: web.shownWaterToday(
        cached<WaterTodayResponse>(waterQuery().queryKey) ?? {
          logs: [],
          totalMl: 0,
        },
        web.waterQueue.getSnapshot(),
        TODAY,
      ).totalMl,
      weights: [...intended.weights.keys()].map((date) => [
        date,
        web.overlayLookup(
          web.outbox.get(date),
          cached<MeasurementLookup>(lookupQuery(date).queryKey) ?? null,
          null,
        )?.item.weightKg ?? null,
      ]),
    }
  }

  const wanted = () => ({
    settings: intended.settings,
    waterMl: [...intended.drinks.values()].reduce((sum, ml) => sum + ml, 0),
    weights: [...intended.weights],
  })

  /** What the server holds of what the user changed. */
  function stored() {
    const rows = new Map(
      server.measurementRows("ana").map((row) => [row.date, row.weight_kg]),
    )
    const user = server.sqlite
      .prepare("SELECT height_cm AS heightCm, language FROM users")
      .get() as Record<string, unknown>
    const water = server.sqlite
      .prepare("SELECT id, amount_ml FROM water_logs")
      .all()

    return {
      settings: Object.fromEntries(
        Object.keys(intended.settings).map((field) => [field, user[field]]),
      ),
      waterMl: water.reduce((sum, row) => sum + Number(row.amount_ml), 0),
      weights: [...intended.weights.keys()].map((date) => [
        date,
        rows.get(date) ?? null,
      ]),
    }
  }

  /** Runs `work` with `next` deciding its requests; those past the end of it are answered. */
  async function withPlans<T>(next: RequestPlan[], work: () => Promise<T>) {
    const kept = plans

    plans = [...next]

    const result = await work()

    plans = kept

    return result
  }

  /** An error told the user the change failed, so what they see after a reload is what they go on from. */
  async function acceptServerState(action: Action) {
    if (action.kind === "save" || action.kind === "delete") {
      await withScreen(lookupQuery(action.date))
      intended.weights.set(
        action.date,
        cached<MeasurementLookup>(lookupQuery(action.date).queryKey)?.item
          .weightKg ?? null,
      )
    } else if (action.kind === "setting") {
      await run(() => queryClient.refetchQueries(web.sessionQueryOptions))

      const user = cached<Record<string, unknown>>(web.queryKeys.sessionUser)

      Object.assign(
        intended.settings,
        Object.fromEntries(
          Object.keys(action.update).map((field) => [field, user?.[field]]),
        ),
      )
    } else {
      await withScreen(waterQuery())

      const logs = cached<WaterTodayResponse>(waterQuery().queryKey)?.logs ?? []

      intended.drinks = new Map(logs.map((log) => [log.id, log.amountMl]))
      lastDrink = null
    }
  }

  /** The user's part of an action, done as the screens do it; true when it ended in an error. */
  async function perform(action: Action) {
    passTime()

    let threw = false

    if (action.kind === "save") {
      const { date, weightKg } = action

      threw = await withScreen(lookupQuery(date), () => {
        intended.weights.set(date, weightKg)

        return web.saveMeasurementOfDate(queryClient, date, { weightKg })
      })
    } else if (action.kind === "delete") {
      const { date } = action

      threw = await withScreen(lookupQuery(date), async () => {
        const lookup = cached<MeasurementLookup>(lookupQuery(date).queryKey)

        // Entry offers Delete only where it shows a record.
        if (web.overlayLookup(web.outbox.get(date), lookup ?? null, null)) {
          intended.weights.set(date, null)
          await web.deleteMeasurementOfDate(queryClient, date)
        }
      })
    } else if (action.kind === "setting") {
      Object.assign(intended.settings, action.update)
      threw = await run(() => web.saveProfile(queryClient, action.update))
    } else if (action.kind === "drink") {
      const amountMl = Math.max(action.amountMl, -shown().waterMl)

      if (amountMl !== 0) {
        const drink = {
          amountMl,
          date: TODAY,
          id: `drink-${++drinks}`,
          loggedAt: new Date().toISOString(),
        }

        threw = await withScreen(waterQuery(), () => {
          lastDrink = drink
          intended.drinks.set(drink.id, amountMl)

          return web.writeWaterLog(queryClient, drink)
        })
      }
    } else if (lastDrink) {
      const drink = lastDrink

      threw = await withScreen(waterQuery(), () => {
        lastDrink = null
        intended.drinks.delete(drink.id)

        return web.undoWaterLog(queryClient, drink)
      })
    }

    if (threw) {
      await withPlans([], () => acceptServerState(action))
    }

    return threw
  }

  const write = ({ action, networks = [] }: Write) =>
    withPlans(
      networks.map((network) => ({ network })),
      () => perform(action),
    )

  /** What `useOutboxSync` does on open, on resume and when the connection returns. */
  async function sync() {
    if (!web.isConfirmedSessionUser("ana")) {
      await run(() => queryClient.refetchQueries(web.sessionQueryOptions))
    }

    await run(() =>
      Promise.all([
        web.syncOutbox(queryClient, "ana"),
        web.flushProfileQueue(queryClient, "ana"),
        web.syncWaterQueue(queryClient, "ana"),
      ]),
    )
  }

  /** Opens the app over what the last run left on the device. */
  async function open() {
    const kept =
      web && web.dehydrate(queryClient, web.persistOptions.dehydrateOptions)

    closed = false
    waiting = []
    web = await loadApp()
    queryClient = web.createQueryClient()

    if (kept) {
      web.hydrate(queryClient, kept)
    }

    await Promise.all([
      web.outboxLoaded,
      web.profileQueueLoaded,
      web.waterQueueLoaded,
    ])
    new web.QueryObserver(queryClient, web.sessionQueryOptions).subscribe(
      () => undefined,
    )
    await settle()
    await sync()
  }

  /** Runs `work`, and opens the app again whenever `next` closes it. */
  const step = (next: RequestPlan[], work: () => Promise<unknown>) =>
    withPlans(next, async () => {
      await work()

      while (closed) {
        await open()
      }
    })

  await open()

  return {
    /** What waits to sync, or failed to. */
    get queued() {
      return {
        measurements: web.outbox.getSnapshot(),
        settings: web.profileQueue.getSnapshot(),
        water: web.waterQueue.getSnapshot(),
      }
    },
    /** Another device's write, straight to the server. */
    writeElsewhere: (method: "DELETE" | "PUT", path: string, body?: object) =>
      send(path, {
        body: body && JSON.stringify(body),
        headers: { "content-type": "application/json" },
        method,
      }),
    /** The JSON the server answers `path` with. */
    read: async (path: string): Promise<unknown> => (await send(path)).json(),
    reopen: (next: RequestPlan[] = []) => step(next, open),
    setOnline(onLine: boolean) {
      connection.onLine = onLine
    },
    shown,
    stored,
    sync: (next: RequestPlan[] = []) => step(next, sync),
    wanted,
    write,
  }
}
