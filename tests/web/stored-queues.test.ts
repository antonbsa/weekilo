import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  type DeviceWaterLog,
  WaterQueue,
} from "../../apps/web/src/lib/water-queue"
import { Outbox } from "../../apps/web/src/lib/outbox"
import { ProfileQueue } from "../../apps/web/src/lib/profile-queue"
import { UpdateProfileRequest } from "../../contracts/auth"
import { MeasurementInput } from "../../contracts/measurements"
import { createDevice } from "./offline-device"
import { DELETED, STORED_QUEUES } from "./stored-queues"

const RELEASES = Object.entries(STORED_QUEUES)
const [, newest] = RELEASES.at(-1)!

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe("changes queued by an earlier release", () => {
  // The API ignores a field it doesn't know, so a renamed one would be lost with no error.
  it.each(RELEASES)("reach the server whole from %s", async (_, stored) => {
    const device = await createDevice({
      prepareServer: ({ insertMeasurement }) =>
        insertMeasurement("ana", {
          date: DELETED.date,
          id: DELETED.id,
          updated_at: DELETED.updatedAt,
          weight_kg: 79,
        }),
      stored,
    })
    const [drink] = Object.values(stored["weekilo-water-queue"])
    const saved = stored["weekilo-outbox"]["2026-06-11"]!

    expect(device.queued).toEqual({
      measurements: [],
      settings: null,
      water: [],
    })
    expect(await device.read("/api/measurements")).toEqual({
      items: [expect.objectContaining({ date: saved.date, ...saved.input! })],
    })
    expect(await device.read("/api/water/today")).toMatchObject({
      logs: [
        {
          amountMl: drink!.amountMl,
          containerName: drink!.containerName ?? null,
          loggedAt: drink!.loggedAt,
        },
      ],
    })
    expect(await device.read("/api/auth/session")).toMatchObject({
      user: stored.default["weekilo-pending-profile"].patch,
    })
  })
})

/** Failing here means a phone can now hold something no sample shows: add one to STORED_QUEUES under the next release. */
describe("the newest sample", () => {
  it("fills every field a change can carry", () => {
    const { patch } = newest.default["weekilo-pending-profile"]
    const { input } = newest["weekilo-outbox"]["2026-06-11"]!

    expect(Object.keys(input!).sort()).toEqual(
      Object.keys(MeasurementInput.shape).sort(),
    )
    // The device's zone is sent when the app opens, never queued.
    expect(["timeZone", ...Object.keys(patch)].sort()).toEqual(
      Object.keys(UpdateProfileRequest.shape).sort(),
    )
  })

  it("is what this build stores", async () => {
    const written = { outbox: {}, profile: {}, water: {} }
    const storeIn = <Entry>(
      store: Record<string, unknown>,
      keyOf: (entry: Entry) => string,
    ) => ({
      clear: async () => undefined,
      read: async () => null,
      readAll: async () => [],
      remove: async () => undefined,
      write: async (entry: Entry) => {
        store[keyOf(entry)] = entry
      },
    })
    const outbox = new Outbox(storeIn(written.outbox, ({ date }) => date))
    const water = new WaterQueue(storeIn(written.water, ({ id }) => id))
    const profile = new ProfileQueue(
      storeIn(written.profile, () => "weekilo-pending-profile"),
    )
    const { patch } = newest.default["weekilo-pending-profile"]
    const { input } = newest["weekilo-outbox"]["2026-06-11"]!
    const { amountMl, containerName, date, id, loggedAt } = Object.values(
      newest["weekilo-water-queue"],
    )[0] as DeviceWaterLog

    await outbox.queueSave(
      "ana",
      "2026-06-11",
      input as MeasurementInput,
      null,
      true,
    )
    await outbox.queueDelete("ana", DELETED.date, DELETED, true)
    await water.queuePut(
      "ana",
      { amountMl, containerName, date, id, loggedAt },
      { attempted: false },
    )
    await profile.queue("ana", patch)

    expect(written).toEqual({
      outbox: newest["weekilo-outbox"],
      profile: newest.default,
      water: newest["weekilo-water-queue"],
    })
  })
})
