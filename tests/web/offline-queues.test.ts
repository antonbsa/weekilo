import * as fc from "fast-check"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  type Action,
  createDevice,
  type Network,
  type RequestPlan,
  TODAY,
  type Write,
} from "./offline-device"

type Step =
  | ({ kind: "write" } & Write)
  | { kind: "offline" }
  | { kind: "online"; requests: RequestPlan[] }
  | { kind: "reopen"; requests: RequestPlan[] }
  | { kind: "sync"; requests: RequestPlan[] }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const anyDate = fc.constantFrom("2026-06-11", TODAY, TODAY, TODAY)
const action: fc.Arbitrary<Action> = fc.oneof(
  {
    arbitrary: fc.record({
      date: anyDate,
      kind: fc.constant("save" as const),
      // Few weights, so different saves often carry the same values.
      weightKg: fc.constantFrom(80, 81, 82),
    }),
    weight: 4,
  },
  {
    arbitrary: fc.record({
      date: anyDate,
      kind: fc.constant("delete" as const),
    }),
    weight: 3,
  },
  {
    arbitrary: fc.record({
      amountMl: fc.constantFrom(250, 500, -250),
      kind: fc.constant("drink" as const),
    }),
    weight: 3,
  },
  {
    arbitrary: fc.constant({ kind: "undo" as const }),
    weight: 3,
  },
  {
    arbitrary: fc.record({
      kind: fc.constant("setting" as const),
      update: fc.oneof(
        fc.record({ heightCm: fc.constantFrom(170, 180) }),
        fc.record({ language: fc.constantFrom("en" as const, "es" as const) }),
      ),
    }),
    weight: 2,
  },
)
const writeNetwork = fc.constantFrom(
  "answered" as const,
  "answered" as const,
  "answered" as const,
  "failed-after" as const,
  "lost-after" as const,
  "lost-before" as const,
)
const write = fc.record({
  action,
  networks: fc.array(writeNetwork, { maxLength: 4 }),
})
const syncNetwork: fc.Arbitrary<Network> = fc.oneof(
  { arbitrary: writeNetwork, weight: 6 },
  {
    arbitrary: fc.constantFrom<Network>("closed-after", "closed-before"),
    weight: 1,
  },
)
const requests = fc.array(
  fc.record(
    { meanwhile: write, network: syncNetwork },
    { requiredKeys: ["network"] },
  ),
  { maxLength: 6 },
)
const step: fc.Arbitrary<Step> = fc.oneof(
  {
    arbitrary: write.map((value) => ({ kind: "write" as const, ...value })),
    weight: 8,
  },
  { arbitrary: fc.constant({ kind: "offline" as const }), weight: 3 },
  {
    arbitrary: fc.record({ kind: fc.constant("online" as const), requests }),
    weight: 3,
  },
  {
    arbitrary: fc.record({ kind: fc.constant("reopen" as const), requests }),
    weight: 1,
  },
  {
    arbitrary: fc.record({ kind: fc.constant("sync" as const), requests }),
    weight: 2,
  },
)

const NOTHING = { measurements: [], settings: null, water: [] }

const save = (weightKg: number, networks?: Write["networks"]): Write => ({
  action: { date: TODAY, kind: "save", weightKg },
  networks,
})
const remove: Write = { action: { date: TODAY, kind: "delete" } }

describe("a direct write whose refresh gets no answer", () => {
  it.each([
    ["save", save(80)],
    ["delete", remove],
  ] satisfies [string, Write][])(
    "%s: a later offline save doesn't conflict with it",
    async (_name, direct) => {
      const device = await createDevice()

      await device.write(save(79))
      // Entry's lookup and the write are answered; reading the record back is not.
      await device.write({
        ...direct,
        networks: ["answered", "answered", "lost-before"],
      })
      expect(device.shown()).toEqual(device.wanted())

      device.setOnline(false)
      await device.write(save(81))
      device.setOnline(true)
      await device.sync()

      expect(device.queued).toEqual(NOTHING)
      expect(device.stored()).toEqual(device.wanted())
    },
  )
})

describe("a measurement whose save got no answer", () => {
  it.each(["right after it", "after the app is reopened"])(
    "is deleted on the server when deleted %s",
    async (when) => {
      const device = await createDevice()

      // Entry's lookup, the save, and the sync that would retry it at once.
      await device.write(save(80, ["answered", "lost-after", "lost-before"]))
      device.setOnline(false)

      if (when === "after the app is reopened") {
        await device.reopen()
      }

      await device.write(remove)
      device.setOnline(true)
      await device.sync()

      expect(device.stored().weights).toEqual([[TODAY, null]])
      expect(device.queued).toEqual(NOTHING)
    },
  )

  it("is deleted on the server when the app closed before the answer", async () => {
    const device = await createDevice()

    device.setOnline(false)
    await device.write(save(80))
    device.setOnline(true)
    // The date's read, the save, and the reopened app's session check.
    await device.sync([
      { network: "answered" },
      { network: "closed-after" },
      { network: "lost-before" },
    ])
    await device.write(remove)
    await device.sync()

    expect(device.stored().weights).toEqual([[TODAY, null]])
    expect(device.queued).toEqual(NOTHING)
  })

  it("is replaced by the next save without a conflict", async () => {
    const device = await createDevice()

    await device.write(save(80, ["answered", "lost-after", "lost-before"]))
    await device.write(save(81))
    await device.sync()

    expect(device.stored().weights).toEqual([[TODAY, 81]])
    expect(device.queued).toEqual(NOTHING)
  })

  it("asks before deleting what another device saved for the date", async () => {
    const device = await createDevice()

    await device.write(save(80, ["answered", "lost-before", "lost-before"]))
    await device.writeElsewhere("PUT", `/api/measurements/by-date/${TODAY}`, {
      weightKg: 90,
    })
    device.setOnline(false)
    await device.write(remove)
    device.setOnline(true)
    await device.sync()

    expect(device.stored().weights).toEqual([[TODAY, 90]])
    expect(device.queued.measurements).toMatchObject([
      { failure: "conflict", op: "delete" },
    ])
  })
})

it("sends nothing for a delete of a save that never left the device", async () => {
  const device = await createDevice()

  device.setOnline(false)
  await device.write(save(80))
  device.setOnline(true)
  // The date's read fails, so the save itself is never requested.
  await device.sync([{ network: "lost-before" }])
  device.setOnline(false)
  await device.write(remove)

  expect(device.queued).toEqual(NOTHING)
})

describe("a drink", () => {
  const drink = (amountMl: number, networks?: Write["networks"]): Write => ({
    action: { amountMl, kind: "drink" },
    networks,
  })
  const undo: Write = { action: { kind: "undo" } }

  it("shows no error when the server stored it before failing", async () => {
    const device = await createDevice()

    // The card's total, then the drink.
    expect(await device.write(drink(250, ["answered", "failed-after"]))).toBe(
      false,
    )
    expect(device.shown().waterMl).toBe(250)
  })

  it.each<[string, Write["networks"], Write["networks"]]>([
    ["whose save got no answer", ["answered", "lost-after"], []],
    ["whose undo got no answer", [], ["answered", "lost-before"]],
  ])("%s is gone from the server once undone", async (_name, saved, undone) => {
    const device = await createDevice()

    await device.write(drink(250, saved))
    await device.write({ ...undo, networks: undone })
    await device.sync()

    expect(device.stored().waterMl).toBe(0)
    expect(device.queued).toEqual(NOTHING)
  })

  it("is gone from the server when undone while it is being sent", async () => {
    const device = await createDevice()

    device.setOnline(false)
    await device.write(drink(250))
    device.setOnline(true)
    await device.sync([{ meanwhile: undo, network: "answered" }])

    expect(device.stored().waterMl).toBe(0)
    expect(device.queued).toEqual(NOTHING)
  })

  it("counts as undone when another device already deleted it", async () => {
    const device = await createDevice()

    await device.write(drink(250))
    await device.writeElsewhere("DELETE", "/api/water/logs/drink-1")

    expect(await device.write(undo)).toBe(false)
    expect(device.shown().waterMl).toBe(0)
  })

  it("that is still queued goes out before a removal that needs it", async () => {
    const device = await createDevice()

    await device.write(drink(500, ["answered", "lost-before"]))

    expect(await device.write(drink(-400))).toBe(false)

    await device.sync()

    expect(device.stored().waterMl).toBe(100)
    expect(device.queued).toEqual(NOTHING)
  })

  it("leaves the queue when undone after the server refused it", async () => {
    const device = await createDevice()

    await device.write(drink(500))
    device.setOnline(false)
    await device.write(drink(-400))
    await device.writeElsewhere("DELETE", "/api/water/logs/drink-1")
    device.setOnline(true)
    await device.sync()

    expect(device.queued.water).toMatchObject([
      { errorCode: "WATER_TOTAL_BELOW_ZERO", status: "failed" },
    ])

    await device.write(undo)

    expect(device.queued).toEqual(NOTHING)
  })
})

describe("a change made while an earlier one is on its way", () => {
  it("replaces a measurement whose record is still being read", async () => {
    const device = await createDevice()

    device.setOnline(false)
    await device.write(save(80))
    device.setOnline(true)
    await device.sync([{ meanwhile: save(81), network: "answered" }])

    expect(device.stored().weights).toEqual([[TODAY, 81]])
    expect(device.queued).toEqual(NOTHING)
  })

  it("keeps showing a setting that still waits", async () => {
    const device = await createDevice()

    device.setOnline(false)
    await device.write({
      action: { kind: "setting", update: { heightCm: 180 } },
    })
    device.setOnline(true)
    await device.sync([
      {
        meanwhile: { action: { kind: "setting", update: { language: "es" } } },
        network: "answered",
      },
      { network: "lost-before" },
    ])

    expect(device.queued.settings).toMatchObject({ patch: { language: "es" } })
    expect(device.shown()).toEqual(device.wanted())
  })
})

describe("random writes, syncs, lost answers and closed apps", () => {
  it(
    "always leave the user's last changes on screen, and in the end on the server",
    { timeout: 60_000 },
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.array(step, { maxLength: 14, size: "max" }),
          async (steps) => {
            const device = await createDevice()

            for (const next of steps) {
              if (next.kind === "write") {
                await device.write(next)
              } else if (next.kind === "offline") {
                device.setOnline(false)
              } else if (next.kind === "reopen") {
                await device.reopen(next.requests)
              } else {
                device.setOnline(true)
                await device.sync(next.requests)
              }

              expect(device.shown()).toEqual(device.wanted())
            }

            device.setOnline(true)
            await device.sync()

            expect(device.queued).toEqual(NOTHING)
            expect(device.stored()).toEqual(device.wanted())
          },
        ),
        process.env.SIMULATION_RUNS
          ? { numRuns: Number(process.env.SIMULATION_RUNS), seed: 1 }
          : { numRuns: 300 },
      )
    },
  )
})
