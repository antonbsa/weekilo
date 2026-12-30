import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { app } from "../../apps/api/src/app"
import { WATER_CONTAINERS_MAX } from "../../domain/water"
import { readBody } from "./contracts"
import { createTestEnv, TEST_ORIGIN } from "./test-env"

const NOW = "2026-06-10T12:00:00.000Z"

function setup() {
  const testEnv = createTestEnv()
  const cookie = testEnv.signIn("ana")
  const send = async (method: string, path: string, body?: unknown) =>
    app.request(
      path,
      {
        body: body === undefined ? undefined : JSON.stringify(body),
        headers: {
          "content-type": "application/json",
          cookie,
          origin: TEST_ORIGIN,
        },
        method,
      },
      testEnv.env,
    )
  const putLog = (id: string, amountMl: number) =>
    send("PUT", `/api/water/logs/${id}`, { amountMl, loggedAt: NOW })
  const deleteLog = (id: string) => send("DELETE", `/api/water/logs/${id}`)
  const totalMl = async () =>
    (
      await readBody(
        await send("GET", "/api/water/today"),
        "GET /api/water/today",
        200,
      )
    ).totalMl
  const goalRows = () =>
    testEnv.sqlite
      .prepare(
        "SELECT target_weight_kg, start_date, end_date FROM goals ORDER BY start_date",
      )
      .all()

  const addContainer = (name: string) =>
    send("POST", "/api/water/containers", { capacityMl: 300, name })
  const containerRows = () =>
    testEnv.sqlite
      .prepare("SELECT name, is_default FROM water_containers ORDER BY name")
      .all()

  return {
    ...testEnv,
    addContainer,
    containerRows,
    deleteLog,
    goalRows,
    putLog,
    send,
    totalMl,
  }
}

/** The statuses in ascending order: which of two concurrent requests wins is up to the database. */
async function statusesOf(responses: Promise<Response>[]) {
  return (await Promise.all(responses)).map(({ status }) => status).sort()
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date(NOW))
})

afterEach(() => {
  vi.useRealTimers()
})

describe("concurrent water writes never take the day's total below 0", () => {
  it("with two removals that only fit one at a time", async () => {
    const { putLog, totalMl } = setup()

    await putLog("drink", 500)

    expect(
      await statusesOf([putLog("removal-1", -400), putLog("removal-2", -400)]),
    ).toEqual([200, 400])
    expect(await totalMl()).toBe(100)
  })

  it("with two deletes that only fit one at a time", async () => {
    const { deleteLog, putLog, totalMl } = setup()

    await putLog("drink-1", 500)
    await putLog("drink-2", 500)
    await putLog("removal", -300)

    expect(
      await statusesOf([deleteLog("drink-1"), deleteLog("drink-2")]),
    ).toEqual([200, 400])
    expect(await totalMl()).toBe(200)
  })

  it("with a removal and the delete of the drink it takes from", async () => {
    const { deleteLog, putLog, totalMl } = setup()

    await putLog("drink", 500)

    expect(
      await statusesOf([putLog("removal", -400), deleteLog("drink")]),
    ).toEqual([200, 400])
    expect([0, 100]).toContain(await totalMl())
  })
})

describe("the same write sent twice at once is accepted twice", () => {
  it("for a removal that empties the day", async () => {
    const { putLog, totalMl } = setup()

    await putLog("drink", 500)

    expect(
      await statusesOf([putLog("removal", -500), putLog("removal", -500)]),
    ).toEqual([200, 200])
    expect(await totalMl()).toBe(0)
  })

  it("for the first measurement of a date, leaving one record", async () => {
    const { jointPainRows, measurementRows, send } = setup()
    const save = (weightKg: number, jointPain: object) =>
      send("PUT", "/api/measurements/by-date/2026-06-10", {
        jointPain,
        weightKg,
      })
    const responses = await Promise.all([
      save(80, { neck: 1 }),
      save(81, { neck: 2 }),
    ])
    const items = await Promise.all(
      responses.map(
        async (response) =>
          (await readBody(response, "PUT /api/measurements/by-date/:date", 200))
            .item,
      ),
    )
    const [row, ...others] = measurementRows("ana")

    expect(others).toEqual([])
    expect(items.map(({ id }) => id)).toEqual([row.id, row.id])
    // Each answer is what its own request saved, whichever came last.
    expect(
      items.map(({ jointPain, weightKg }) => ({ jointPain, weightKg })),
    ).toEqual([
      { jointPain: { neck: 1 }, weightKg: 80 },
      { jointPain: { neck: 2 }, weightKg: 81 },
    ])
    expect(jointPainRows("ana")).toEqual([
      {
        joint: "neck",
        level: row.weight_kg === 80 ? 1 : 2,
        measurement_id: row.id,
      },
    ])
  })

  it("for the first goal, leaving one active", async () => {
    const { goalRows, insertMeasurement, send } = setup()
    const save = () =>
      send("PUT", "/api/goal", {
        intent: "new",
        targetWeightKg: 80,
        type: "lose",
      })

    insertMeasurement("ana", { date: "2026-06-01", weight_kg: 90 })

    const goals = await Promise.all(
      (await Promise.all([save(), save()])).map(
        async (response) =>
          (await readBody(response, "PUT /api/goal", 200)).goal,
      ),
    )
    const active = await readBody(
      await send("GET", "/api/goal"),
      "GET /api/goal",
      200,
    )

    expect(goals).toEqual([active.goal, active.goal])
    expect(goalRows()).toEqual([
      { end_date: null, start_date: "2026-06-10", target_weight_kg: 80 },
    ])
  })

  it("for a new version of a goal, closing the previous one once", async () => {
    const { goalRows, insertMeasurement, send } = setup()
    const save = (targetWeightKg: number) =>
      send("PUT", "/api/goal", { intent: "new", targetWeightKg, type: "lose" })

    insertMeasurement("ana", { date: "2026-06-01", weight_kg: 90 })
    vi.setSystemTime(new Date("2026-06-05T12:00:00.000Z"))
    await save(80)
    vi.setSystemTime(new Date(NOW))

    expect(await statusesOf([save(75), save(75)])).toEqual([200, 200])
    expect(goalRows()).toEqual([
      {
        end_date: "2026-06-09",
        start_date: "2026-06-05",
        target_weight_kg: 80,
      },
      { end_date: null, start_date: "2026-06-10", target_weight_kg: 75 },
    ])
  })

  it("for a goal replacing one started today, keeping one", async () => {
    const { goalRows, insertMeasurement, send } = setup()
    const save = (targetWeightKg: number) =>
      send("PUT", "/api/goal", { intent: "new", targetWeightKg, type: "lose" })

    insertMeasurement("ana", { date: "2026-06-01", weight_kg: 90 })
    await save(80)

    expect(await statusesOf([save(75), save(75)])).toEqual([200, 200])
    expect(goalRows()).toEqual([
      { end_date: null, start_date: "2026-06-10", target_weight_kg: 75 },
    ])
  })

  it("for turning Water on, leaving one container", async () => {
    const { containerRows, send } = setup()
    const turnOn = () => send("PATCH", "/api/me", { waterEnabled: true })

    expect(await statusesOf([turnOn(), turnOn()])).toEqual([200, 200])
    expect(containerRows()).toMatchObject([{ is_default: 1 }])
  })
})

describe("water containers created at once keep their rules", () => {
  it("refuses the second of the same name", async () => {
    const { addContainer, containerRows } = setup()
    const responses = await Promise.all([
      addContainer("Cup"),
      addContainer("Cup"),
    ])
    const refused = responses.find(({ status }) => status !== 201)

    expect(
      await readBody(refused!, "POST /api/water/containers", 400),
    ).toMatchObject({ code: "WATER_CONTAINER_NAME_TAKEN" })
    expect(containerRows()).toEqual([{ is_default: 1, name: "Cup" }])
  })

  it("makes only one of the first two the default", async () => {
    const { addContainer, containerRows } = setup()

    expect(await statusesOf([addContainer("A"), addContainer("B")])).toEqual([
      201, 201,
    ])
    expect(
      containerRows()
        .map((row) => row.is_default)
        .sort(),
    ).toEqual([0, 1])
  })

  it("refuses the second when only one more fits", async () => {
    const { addContainer, containerRows } = setup()

    for (let index = 1; index < WATER_CONTAINERS_MAX; index += 1) {
      await addContainer(`Cup ${index}`)
    }

    const responses = await Promise.all([addContainer("A"), addContainer("B")])
    const refused = responses.find(({ status }) => status !== 201)

    expect(
      await readBody(refused!, "POST /api/water/containers", 400),
    ).toMatchObject({ code: "WATER_CONTAINER_LIMIT_REACHED" })
    expect(containerRows()).toHaveLength(WATER_CONTAINERS_MAX)
  })
})

describe("concurrent JSON imports keep the conflict rules", () => {
  it("with two files whose goals overlap and whose water is of the same day", async () => {
    const { goalRows, send, totalMl } = setup()
    const fileOf = (startDate: string) => ({
      version: 1,
      exportedAt: NOW,
      measurements: [],
      goals: [
        {
          type: "lose",
          targetWeightKg: 70,
          toleranceKg: null,
          deadline: null,
          weeklyRateKg: null,
          targetBodyFatPercentage: null,
          targetMusclePercentage: null,
          targetWaistCm: null,
          startWeightKg: 80,
          startBodyFatPercentage: null,
          startMusclePercentage: null,
          startWaistCm: null,
          startDate,
          endDate: "2026-05-31",
        },
      ],
      water: [{ date: "2026-06-10", totalMl: 400 }],
    })

    expect(
      await statusesOf([
        send("POST", "/api/import/json", fileOf("2026-05-01")),
        send("POST", "/api/import/json", fileOf("2026-05-15")),
      ]),
    ).toEqual([200, 200])
    expect(goalRows()).toHaveLength(1)
    expect(await totalMl()).toBe(400)
  })
})
