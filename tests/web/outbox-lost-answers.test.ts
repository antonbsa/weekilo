import * as fc from "fast-check"
import { describe, expect, it } from "vitest"

import {
  Outbox,
  type OutboxBase,
  type OutboxEntry,
} from "../../apps/web/src/lib/outbox"
import {
  createOutboxSync,
  type SyncGateway,
} from "../../apps/web/src/lib/outbox-sync"
import type {
  Measurement,
  MeasurementInput,
} from "../../contracts/measurements"

const USER = "u1"
const DATES = ["2026-06-10", "2026-06-11"] as const

/** Whether a request and its answer arrive; `closed-*` closes the app while the request is out. */
type Network =
  | "answered"
  | "closed-after"
  | "closed-before"
  | "lost-after"
  | "lost-before"

type Write = { date: string; network: Network | "offline" } & (
  | { kind: "delete" }
  | { kind: "save"; weightKg: number }
)

/** One request of a sync run, with a write the user may make while it is out. */
type Request = { meanwhile?: Write; network: Network }

type Step =
  | Write
  | { kind: "refresh"; date: string }
  | { kind: "reopen" }
  | { kind: "sync"; requests: Request[] }

function createServer() {
  const records = new Map<string, Measurement>()
  let ids = 0
  let clock = 0

  return {
    read: (date: string) => records.get(date) ?? null,
    remove: (id: string) => {
      for (const [date, record] of records) {
        if (record.id === id) {
          records.delete(date)
        }
      }
    },
    save: (date: string, input: MeasurementInput) => {
      const current = records.get(date)
      const updatedAt = `t${++clock}`
      const record: Measurement = {
        alcohol: null,
        bodyFatPercentage: null,
        createdAt: current?.createdAt ?? updatedAt,
        date,
        disposition: null,
        energy: null,
        id: current?.id ?? `m${++ids}`,
        jointPain: {},
        musclePercentage: null,
        notes: null,
        offProtocol: null,
        restingMetabolismKcal: null,
        sick: null,
        sleepHours: null,
        updatedAt,
        waistCm: null,
        weightKg: input.weightKg,
      }

      records.set(date, record)

      return record
    },
  }
}

const noAnswer = () => new TypeError("Failed to fetch")

/** The app on one device, following `measurement-writes.ts` and `outbox-store.ts`: what survives a close is the stored queue and the cached records. */
async function createDevice(server: ReturnType<typeof createServer>) {
  const stored = new Map<string, OutboxEntry>()
  const cache = new Map<string, Measurement>()
  /** What the user last asked of each date: its weight, or null for no record. */
  const intended = new Map<string, number | null>()
  let requests: Request[] = []
  let close = () => {}
  let outbox: Outbox
  let sync: ReturnType<typeof createOutboxSync>

  function remember(date: string, record: Measurement | null) {
    if (record) {
      cache.set(date, record)
    } else {
      cache.delete(date)
    }
  }

  function baseOf(date: string): OutboxBase | null {
    const record = cache.get(date)

    return record ? { id: record.id, updatedAt: record.updatedAt } : null
  }

  async function request<T>(apply: () => T): Promise<T> {
    const { meanwhile, network } = requests.shift() ?? { network: "answered" }

    if (meanwhile) {
      await write(meanwhile)
    }

    if (network === "lost-before") {
      throw noAnswer()
    }

    if (network === "closed-before") {
      close()

      return new Promise<never>(() => {})
    }

    const answer = apply()

    if (network === "lost-after") {
      throw noAnswer()
    }

    if (network === "closed-after") {
      close()

      return new Promise<never>(() => {})
    }

    return answer
  }

  const gateway: SyncGateway = {
    read: (date) => request(() => server.read(date)),
    remove: (id) => request(() => server.remove(id)),
    save: (date, input) => request(() => server.save(date, input)),
  }

  async function open() {
    outbox = new Outbox({
      clear: async () => stored.clear(),
      readAll: async () => structuredClone([...stored.values()]),
      remove: async (date) => {
        stored.delete(date)
      },
      write: async (entry) => {
        stored.set(entry.date, structuredClone(entry))
      },
    })
    sync = createOutboxSync(outbox, gateway)
    await outbox.load()
  }

  const startSync = () =>
    sync(USER, {
      onSent: (entry, measurement) => remember(entry.date, measurement),
    })

  async function runSync(next: Request[] = []) {
    requests = [...next]

    const closed = new Promise<"closed">((resolve) => {
      close = () => resolve("closed")
    })

    if ((await Promise.race([startSync(), closed])) === "closed") {
      await open()
    }

    requests = []
  }

  async function save(
    date: string,
    weightKg: number,
    network: Write["network"] = "answered",
  ) {
    const input = { weightKg }

    intended.set(date, weightKg)

    if (outbox.get(date) || network === "offline") {
      await outbox.queueSave(USER, date, input, baseOf(date))

      return
    }

    if (network === "answered") {
      remember(date, server.save(date, input))

      return
    }

    if (network.endsWith("after")) {
      server.save(date, input)
    }

    await outbox.queueSave(USER, date, input, baseOf(date), true)
  }

  async function remove(date: string, network: Write["network"] = "answered") {
    const entry = outbox.get(date)
    const record = cache.get(date)

    // Entry offers Delete only where it shows a record.
    if (entry ? entry.op === "delete" : !record) {
      return
    }

    intended.set(date, null)

    if (entry || network === "offline") {
      await outbox.queueDelete(USER, date, baseOf(date))

      return
    }

    if (network === "answered") {
      server.remove(record!.id)
      remember(date, null)

      return
    }

    if (network.endsWith("after")) {
      server.remove(record!.id)
    }

    await outbox.queueDelete(USER, date, baseOf(date), true)
  }

  async function write(change: Write) {
    // A direct request has nobody to answer it once the app closes, so only sync requests close it.
    const network = change.network.startsWith("closed")
      ? (change.network.replace("closed", "lost") as Network)
      : change.network

    await (change.kind === "save"
      ? save(change.date, change.weightKg, network)
      : remove(change.date, network))

    // The app syncs in the background after queueing; during a run this asks it for one more pass.
    if (outbox.isSyncing) {
      startSync().catch(() => undefined)
    }
  }

  await open()

  return {
    intended,
    get entries() {
      return outbox.getSnapshot()
    },
    refresh: (date: string) => remember(date, server.read(date)),
    remove,
    reopen: open,
    save,
    sync: runSync,
    write,
  }
}

const [date] = DATES

describe("outbox after a lost answer", () => {
  it.each(["right after the lost answer", "after the app is reopened"])(
    "deletes on the server a record deleted %s",
    async (when) => {
      const server = createServer()
      const device = await createDevice(server)

      await device.save(date, 80, "offline")
      await device.sync([{ network: "answered" }, { network: "lost-after" }])

      if (when === "after the app is reopened") {
        await device.reopen()
      }

      await device.remove(date)
      await device.sync()

      expect(server.read(date)).toBeNull()
      expect(device.entries).toEqual([])
    },
  )

  it("remembers a save sent just before the app was closed", async () => {
    const server = createServer()
    const device = await createDevice(server)

    await device.save(date, 80, "offline")
    await device.sync([{ network: "answered" }, { network: "closed-after" }])
    await device.remove(date)
    await device.sync()

    expect(server.read(date)).toBeNull()
    expect(device.entries).toEqual([])
  })

  it("sends nothing for a delete of a save that never left the device", async () => {
    const server = createServer()
    const device = await createDevice(server)

    await device.save(date, 80, "offline")
    // The date's read fails, so the save itself is never requested.
    await device.sync([{ network: "lost-before" }])
    await device.remove(date)

    expect(device.entries).toEqual([])
  })

  it("asks before deleting a record another device created for the date", async () => {
    const server = createServer()
    const device = await createDevice(server)

    await device.save(date, 80, "lost-before")
    server.save(date, { weightKg: 90 })
    await device.remove(date)
    await device.sync()

    expect(server.read(date)?.weightKg).toBe(90)
    expect(device.entries).toMatchObject([
      { failure: "conflict", op: "delete" },
    ])
  })

  it("saves over its own unanswered save without a conflict", async () => {
    const server = createServer()
    const device = await createDevice(server)

    await device.save(date, 80, "lost-after")
    await device.save(date, 81)
    await device.sync()

    expect(server.read(date)?.weightKg).toBe(81)
    expect(device.entries).toEqual([])
  })
})

const date_ = fc.constantFrom(...DATES)
// Few weights, so different saves often carry the same values.
const weightKg = fc.constantFrom(80, 81, 82)
const network = fc.constantFrom<Network>(
  "answered",
  "answered",
  "lost-before",
  "lost-after",
  "closed-before",
  "closed-after",
)
const writeNetwork = fc.oneof(network, fc.constant("offline" as const))
const writeStep: fc.Arbitrary<Write> = fc.oneof(
  fc.record({
    date: date_,
    kind: fc.constant("save" as const),
    network: writeNetwork,
    weightKg,
  }),
  fc.record({
    date: date_,
    kind: fc.constant("delete" as const),
    network: writeNetwork,
  }),
)
const step: fc.Arbitrary<Step> = fc.oneof(
  { arbitrary: writeStep, weight: 4 },
  {
    arbitrary: fc.record({
      kind: fc.constant("sync" as const),
      requests: fc.array(
        fc.record(
          { meanwhile: writeStep, network },
          { requiredKeys: ["network"] },
        ),
        { maxLength: 6 },
      ),
    }),
    weight: 3,
  },
  { arbitrary: fc.constant({ kind: "reopen" as const }), weight: 1 },
  {
    arbitrary: fc.record({
      date: date_,
      kind: fc.constant("refresh" as const),
    }),
    weight: 1,
  },
)

describe("outbox with random saves, deletes, syncs and lost answers", () => {
  it("leaves the server with the user's last change of each date", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(step, { maxLength: 30, size: "max" }),
        async (steps) => {
          const server = createServer()
          const device = await createDevice(server)

          for (const next of steps) {
            if (next.kind === "sync") {
              await device.sync(next.requests)
            } else if (next.kind === "reopen") {
              await device.reopen()
            } else if (next.kind === "refresh") {
              device.refresh(next.date)
            } else {
              await device.write(next)
            }
          }

          await device.sync()

          expect(device.entries).toEqual([])

          for (const [day, expected] of device.intended) {
            expect(server.read(day)?.weightKg ?? null).toBe(expected)
          }
        },
      ),
      { numRuns: 500 },
    )
  })
})
