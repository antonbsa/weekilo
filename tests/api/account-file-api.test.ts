import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { app } from "../../apps/api/src/app"
import type { AccountFile } from "../../contracts/account-file"
import { readBody } from "./contracts"
import { createTestEnv, TEST_ORIGIN } from "./test-env"

const NOW = "2026-06-10T12:00:00.000Z"

function setup() {
  const testEnv = createTestEnv()
  const ana = testEnv.signIn("ana")
  const send = async (
    method: string,
    cookie: string,
    path: string,
    body?: unknown,
  ) =>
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
  const expectOk = async (response: Promise<Response>) =>
    expect((await response).ok).toBe(true)
  const exportFile = async (cookie: string): Promise<AccountFile> =>
    readBody(
      await send("GET", cookie, "/api/export/json"),
      "GET /api/export/json",
      200,
    )

  /** Records through the API one full and one minimal measurement, an ended and an active goal, and water in and out of a container. */
  async function record(cookie: string) {
    await expectOk(
      send("PUT", cookie, "/api/measurements/by-date/2026-05-01", {
        weightKg: 80.35,
        bodyFatPercentage: 20.1,
        musclePercentage: 40.2,
        restingMetabolismKcal: 1700,
        waistCm: 90.5,
        sleepHours: 7.5,
        disposition: 4,
        energy: 3,
        alcohol: 0,
        offProtocol: true,
        sick: true,
        jointPain: { kneeLeft: 2, neck: 5 },
        notes: 'Água "fria" 💧',
      }),
    )
    await expectOk(
      send("PUT", cookie, "/api/measurements/by-date/2026-06-01", {
        weightKg: 79,
      }),
    )
    await expectOk(
      send("PUT", cookie, "/api/goal", {
        type: "lose",
        targetWeightKg: 75,
        deadline: "2026-08-01",
        targetWaistCm: 85,
        startDate: "2026-05-02",
      }),
    )
    await expectOk(
      send("PUT", cookie, "/api/goal", {
        type: "maintain",
        targetWeightKg: 78,
        toleranceKg: 1,
        startDate: "2026-06-02",
      }),
    )
    await expectOk(
      send("PUT", cookie, "/api/water/logs/bottle", {
        amountMl: 500,
        containerName: "Bottle",
        loggedAt: "2026-06-09T12:00:00.000Z",
      }),
    )
    await expectOk(
      send("PUT", cookie, "/api/water/logs/removal", {
        amountMl: -200,
        loggedAt: "2026-06-09T13:00:00.000Z",
      }),
    )
  }

  return { ...testEnv, ana, exportFile, record, send }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date(NOW))
})

afterEach(() => {
  vi.useRealTimers()
})

describe("GET /api/export/json", () => {
  it("holds every measurement, goal and water log with all their fields", async () => {
    const { ana, exportFile, record } = setup()

    await record(ana)

    expect(await exportFile(ana)).toEqual({
      version: 1,
      exportedAt: NOW,
      measurements: [
        {
          date: "2026-05-01",
          weightKg: 80.35,
          bodyFatPercentage: 20.1,
          musclePercentage: 40.2,
          restingMetabolismKcal: 1700,
          waistCm: 90.5,
          sleepHours: 7.5,
          disposition: 4,
          energy: 3,
          alcohol: 0,
          offProtocol: true,
          sick: true,
          jointPain: { kneeLeft: 2, neck: 5 },
          notes: 'Água "fria" 💧',
          createdAt: NOW,
          updatedAt: NOW,
        },
        {
          date: "2026-06-01",
          weightKg: 79,
          bodyFatPercentage: null,
          musclePercentage: null,
          restingMetabolismKcal: null,
          waistCm: null,
          sleepHours: null,
          disposition: null,
          energy: null,
          alcohol: null,
          offProtocol: null,
          sick: null,
          jointPain: {},
          notes: null,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
      goals: [
        {
          type: "lose",
          targetWeightKg: 75,
          toleranceKg: null,
          deadline: "2026-08-01",
          weeklyRateKg: null,
          targetBodyFatPercentage: null,
          targetMusclePercentage: null,
          targetWaistCm: 85,
          startWeightKg: 80.35,
          startBodyFatPercentage: 20.1,
          startMusclePercentage: 40.2,
          startWaistCm: 90.5,
          startDate: "2026-05-02",
          endDate: "2026-06-01",
        },
        {
          type: "maintain",
          targetWeightKg: 78,
          toleranceKg: 1,
          deadline: null,
          weeklyRateKg: null,
          targetBodyFatPercentage: null,
          targetMusclePercentage: null,
          targetWaistCm: null,
          startWeightKg: 79,
          startBodyFatPercentage: 20.1,
          startMusclePercentage: 40.2,
          startWaistCm: 90.5,
          startDate: "2026-06-02",
          endDate: null,
        },
      ],
      waterLogs: [
        {
          id: "bottle",
          amountMl: 500,
          loggedAt: "2026-06-09T12:00:00.000Z",
          date: "2026-06-09",
          containerName: "Bottle",
        },
        {
          id: "removal",
          amountMl: -200,
          loggedAt: "2026-06-09T13:00:00.000Z",
          date: "2026-06-09",
          containerName: null,
        },
      ],
    })
  })

  it("ignores the account's units, hidden fields and Water switch", async () => {
    const { ana, exportFile, record, sqlite } = setup()

    await record(ana)

    const before = await exportFile(ana)

    sqlite
      .prepare(
        "UPDATE users SET weight_unit = 'lb', length_unit = 'in', measurement_fields = '[]', water_enabled = 0",
      )
      .run()

    expect(await exportFile(ana)).toEqual(before)
  })

  it("is a valid file with empty lists for an account with no data", async () => {
    const { ana, exportFile } = setup()

    expect(await exportFile(ana)).toEqual({
      version: 1,
      exportedAt: NOW,
      measurements: [],
      goals: [],
      waterLogs: [],
    })
  })

  it("downloads as a file", async () => {
    const { ana, send } = setup()
    const response = await send("GET", ana, "/api/export/json")

    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="weekilo-export.json"',
    )
  })

  it("requires a session", async () => {
    const { send } = setup()

    expect((await send("GET", "", "/api/export/json")).status).toBe(401)
  })
})
