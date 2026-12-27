import { QueryClient } from "@tanstack/react-query"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { SessionUser } from "../../contracts/auth"
import type { MeasurementInput } from "../../contracts/measurements"

// Node has no IndexedDB, and each test starts with an empty device.
vi.mock("idb-keyval", () => ({
  clear: async () => undefined,
  createStore: () => undefined,
  del: async () => undefined,
  entries: async () => [],
  get: async () => undefined,
  set: async () => undefined,
}))

const DATE = "2026-06-10"
const input = { weightKg: 80 } as MeasurementInput
const user = {
  heightCm: 170,
  id: "u1",
  language: "en",
  waterEnabled: false,
  waterTargetMl: null,
} as SessionUser

type Sent = { body: unknown; method: string; path: string }

let answerSession: (id: string | null) => void
let queryClient: QueryClient
/** The server answers a write once this settles. */
let writeAnswered: Promise<void>
let writes: Sent[]
let app: Awaited<ReturnType<typeof openApp>>

/** Fresh modules, since the confirmation and the queues live in them. */
async function openApp() {
  vi.resetModules()

  const [auth, measurements, outboxStore, profile, keys] = await Promise.all([
    import("../../apps/web/src/api/auth"),
    import("../../apps/web/src/api/measurement-writes"),
    import("../../apps/web/src/api/outbox-store"),
    import("../../apps/web/src/api/profile-queue-store"),
    import("../../apps/web/src/api/query-keys"),
  ])

  return { ...auth, ...keys, ...measurements, ...outboxStore, ...profile }
}

beforeEach(async () => {
  writes = []
  writeAnswered = Promise.resolve()

  const session = new Promise<string | null>((resolve) => {
    answerSession = resolve
  })

  vi.stubGlobal("navigator", { onLine: true })
  vi.stubGlobal("fetch", async (path: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET"

    if (path === "/api/auth/session") {
      const id = await session

      return id === null
        ? new Response(null, { status: 401 })
        : Response.json({ user: { ...user, id } })
    }

    if (method === "GET") {
      return Response.json(null)
    }

    const body = init.body ? JSON.parse(String(init.body)) : undefined

    writes.push({ body, method, path })
    await writeAnswered

    return path === "/api/me"
      ? Response.json({ user: { ...user, ...body } })
      : Response.json({ date: DATE, id: "m1", updatedAt: "t1", ...body })
  })

  app = await openApp()
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  queryClient.setQueryDefaults(app.queryKeys.sessionUser, {
    queryFn: app.getSessionUser,
  })
  // The user the device restored; the server has not answered yet.
  queryClient.setQueryData(app.queryKeys.sessionUser, user)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

/** The session check of the open, answered with `id`, and the sync it triggers. */
async function confirm(id: string) {
  answerSession(id)
  await app.getSessionUser()
  await Promise.all([
    app.syncOutbox(queryClient, id),
    app.flushProfileQueue(queryClient, id),
  ])
}

describe("before the server confirms the restored user", () => {
  it("keeps a measurement save and delete on the device", async () => {
    await expect(
      app.saveMeasurementOfDate(queryClient, DATE, input),
    ).resolves.toBe("queued")
    await expect(
      app.deleteMeasurementOfDate(queryClient, "2026-06-11"),
    ).resolves.toBe("queued")

    expect(writes).toEqual([])
  })

  it("keeps a profile edit on the device", async () => {
    await expect(
      app.saveProfile(queryClient, { heightCm: 180 }),
    ).resolves.toMatchObject({ queued: true, user: { heightCm: 180 } })

    expect(writes).toEqual([])
  })

  it("sends what waited once the server names the same user", async () => {
    await app.saveMeasurementOfDate(queryClient, DATE, input)
    await app.saveProfile(queryClient, { heightCm: 180 })
    await confirm("u1")

    expect(writes.map(({ body }) => body)).toEqual(
      expect.arrayContaining([input, { heightCm: 180 }]),
    )
    expect(app.outbox.getSnapshot()).toEqual([])
    expect(app.profileQueue.getSnapshot()).toBeNull()
  })

  it("discards what waited once the server names someone else", async () => {
    await app.saveMeasurementOfDate(queryClient, DATE, input)
    await app.saveProfile(queryClient, { heightCm: 180 })
    await confirm("u2")

    expect(writes).toEqual([])
    expect(app.outbox.getSnapshot()).toEqual([])
    expect(app.profileQueue.getSnapshot()).toBeNull()
  })
})

describe("turning Water on for the first time", () => {
  const turnOn = () => app.saveProfile(queryClient, { waterEnabled: true })

  it("waits for the confirmation, then goes straight to the server", async () => {
    const saved = turnOn()

    await new Promise((resolve) => setTimeout(resolve))
    expect(writes).toEqual([])

    answerSession("u1")

    await expect(saved).resolves.toMatchObject({ queued: false })
    expect(writes).toEqual([
      { body: { waterEnabled: true }, method: "PATCH", path: "/api/me" },
    ])
  })

  it.each([["someone else", "u2"] as const, ["nobody", null] as const])(
    "fails without sending when the server names %s",
    async (_who, id) => {
      const saved = turnOn()

      answerSession(id)

      await expect(saved).rejects.toMatchObject({ code: "SAVE_PROFILE_FAILED" })
      expect(writes).toEqual([])
    },
  )
})

describe("after the confirmation", () => {
  it("sends writes directly", async () => {
    await confirm("u1")

    await expect(
      app.saveMeasurementOfDate(queryClient, DATE, input),
    ).resolves.toBe("sent")
    await expect(
      app.saveProfile(queryClient, { heightCm: 180 }),
    ).resolves.toMatchObject({ queued: false })
  })

  it("sends an edit made while the queued one is on its way", async () => {
    await app.saveProfile(queryClient, { heightCm: 180 })
    answerSession("u1")
    await app.getSessionUser()

    let answerWrite = () => {}

    writeAnswered = new Promise((resolve) => {
      answerWrite = resolve
    })

    const flushed = app.flushProfileQueue(queryClient, "u1")

    await vi.waitFor(() => expect(writes).toHaveLength(1))
    await app.saveProfile(queryClient, { language: "es" })
    answerWrite()
    await flushed

    expect(app.profileQueue.getSnapshot()).toBeNull()
    expect(writes.at(-1)?.body).toMatchObject({ language: "es" })
  })
})
