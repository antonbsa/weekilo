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

  const preview = async (cookie: string, file: unknown) =>
    readBody(
      await send("POST", cookie, "/api/import/json/preview", file),
      "POST /api/import/json/preview",
      200,
    )
  const importFile = async (cookie: string, file: unknown) =>
    readBody(
      await send("POST", cookie, "/api/import/json", file),
      "POST /api/import/json",
      200,
    )

  return { ...testEnv, ana, exportFile, importFile, preview, record, send }
}

const MEASUREMENT: AccountFile["measurements"][number] = {
  date: "2026-05-01",
  weightKg: 80,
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
  createdAt: "2026-05-01T09:00:00.000Z",
  updatedAt: "2026-05-01T10:00:00.000Z",
}

const GOAL: AccountFile["goals"][number] = {
  type: "lose",
  targetWeightKg: 75,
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
  startDate: "2026-05-01",
  endDate: null,
}

const LOG: AccountFile["waterLogs"][number] = {
  id: "log-1",
  amountMl: 500,
  loggedAt: "2026-05-01T12:00:00.000Z",
  date: "2026-05-01",
  containerName: null,
}

const fileWith = (lists: Partial<AccountFile> = {}): AccountFile => ({
  version: 1,
  exportedAt: "2026-06-01T12:00:00.000Z",
  measurements: [],
  goals: [],
  waterLogs: [],
  ...lists,
})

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

describe("JSON import", () => {
  it("gives an empty account the same data the file came from", async () => {
    const { ana, exportFile, importFile, record, signIn } = setup()

    await record(ana)

    const file = await exportFile(ana)
    const bia = signIn("bia")

    vi.setSystemTime(new Date("2026-06-20T12:00:00.000Z"))

    expect(await importFile(bia, file)).toEqual({
      measurements: 2,
      goals: 2,
      waterLogs: 2,
    })
    expect(await exportFile(bia)).toEqual({
      ...file,
      exportedAt: "2026-06-20T12:00:00.000Z",
    })
  })

  it("keeps every digit of a value, such as the averages goals start from", async () => {
    const { ana, exportFile, importFile } = setup()
    const measurements = Array.from({ length: 300 }, (_, index) => ({
      ...MEASUREMENT,
      date: new Date(Date.UTC(2025, 0, 1 + index)).toISOString().slice(0, 10),
      weightKg: 60 + (index * 7.77) / 13,
      waistCm: 70 + index / 7,
    }))
    const file = fileWith({
      goals: [{ ...GOAL, startWeightKg: 562.1 / 7 }],
      measurements,
    })

    await importFile(ana, file)

    const exported = await exportFile(ana)

    expect(exported.measurements).toEqual(measurements)
    expect(exported.goals).toEqual(file.goals)
  })

  it("previews an import into an empty account without writing", async () => {
    const { ana, exportFile, preview } = setup()
    const file = fileWith({
      goals: [GOAL],
      measurements: [MEASUREMENT],
      waterLogs: [LOG],
    })

    expect(await preview(ana, file)).toEqual({
      exportedAt: file.exportedAt,
      measurements: { created: 1, replacedDates: [] },
      goals: { created: 1, ignored: [] },
      waterLogs: { created: 1, alreadyStored: 0, refusedDates: [] },
    })
    expect(await exportFile(ana)).toMatchObject({
      goals: [],
      measurements: [],
      waterLogs: [],
    })
  })

  it("adds no goal or water log the second time", async () => {
    const { ana, exportFile, importFile, preview, record } = setup()

    await record(ana)

    const file = await exportFile(ana)

    expect(await preview(ana, file)).toMatchObject({
      measurements: { created: 0, replacedDates: ["2026-05-01", "2026-06-01"] },
      goals: {
        created: 0,
        ignored: [
          {
            type: "lose",
            targetWeightKg: 75,
            startDate: "2026-05-02",
            endDate: "2026-06-01",
          },
          { startDate: "2026-06-02", endDate: null },
        ],
      },
      waterLogs: { created: 0, alreadyStored: 2, refusedDates: [] },
    })
    expect(await importFile(ana, file)).toEqual({
      measurements: 2,
      goals: 0,
      waterLogs: 0,
    })
    expect(await exportFile(ana)).toEqual(file)
  })

  it("replaces the whole day, clearing the fields that are empty in the file, and keeps the other days", async () => {
    const { ana, exportFile, importFile, measurementRows, record } = setup()

    await record(ana)

    const [before] = measurementRows("ana")
    const replacement = {
      ...MEASUREMENT,
      energy: 2,
      jointPain: { hipLeft: 1 },
    }

    await importFile(ana, fileWith({ measurements: [replacement] }))

    const { measurements } = await exportFile(ana)

    expect(measurements[0]).toEqual(replacement)
    expect(measurements[1]).toMatchObject({ date: "2026-06-01", weightKg: 79 })
    expect(measurementRows("ana")[0]!.id).toBe(before!.id)
  })

  it("ignores only the goals that overlap one in the account, whose active goal never changes", async () => {
    const { ana, exportFile, importFile, preview } = setup()
    const active = { ...GOAL, startDate: "2026-05-01", targetWeightKg: 70 }
    const ended = (startDate: string, endDate: string) => ({
      ...GOAL,
      startDate,
      endDate,
    })

    await importFile(ana, fileWith({ goals: [active] }))

    const file = fileWith({
      goals: [
        ended("2026-01-01", "2026-03-31"),
        // Its last day is the active goal's first one.
        ended("2026-04-01", "2026-05-01"),
        { ...GOAL, startDate: "2026-05-02" },
      ],
    })

    expect((await preview(ana, file)).goals).toMatchObject({
      created: 1,
      ignored: [{ startDate: "2026-04-01" }, { startDate: "2026-05-02" }],
    })
    expect(await importFile(ana, file)).toMatchObject({ goals: 1 })
    expect((await exportFile(ana)).goals).toEqual([file.goals[0], active])
  })

  it("makes the file's active goal the account's when the account has none", async () => {
    const { ana, exportFile, importFile } = setup()
    const ended = { ...GOAL, startDate: "2026-01-01", endDate: "2026-04-30" }

    await importFile(ana, fileWith({ goals: [ended] }))
    await importFile(ana, fileWith({ goals: [GOAL] }))

    expect((await exportFile(ana)).goals).toEqual([ended, GOAL])
  })

  it("accepts a goal whose deadline passed and water logged long ago", async () => {
    const { ana, importFile } = setup()
    const file = fileWith({
      goals: [{ ...GOAL, startDate: "2024-01-01", deadline: "2024-03-01" }],
      waterLogs: [
        { ...LOG, date: "2024-01-01", loggedAt: "2024-01-01T12:00:00.000Z" },
      ],
    })

    expect(await importFile(ana, file)).toMatchObject({
      goals: 1,
      waterLogs: 1,
    })
  })

  it("keeps the account's logs on a date whose total would fall below 0", async () => {
    const { ana, exportFile, importFile, insertWaterLog, preview } = setup()

    insertWaterLog("ana", "2026-05-01", 300)
    insertWaterLog("ana", "2026-05-02", 300)

    const later = { ...LOG, loggedAt: "2026-05-03T12:00:00.000Z" }
    const removal = { ...later, amountMl: -500 }
    const file = fileWith({
      waterLogs: [
        { ...removal, id: "a" },
        { ...later, id: "b", amountMl: 100 },
        { ...removal, id: "c", date: "2026-05-02" },
        { ...later, id: "d", amountMl: 200, date: "2026-05-02" },
      ],
    })

    expect((await preview(ana, file)).waterLogs).toEqual({
      created: 2,
      alreadyStored: 0,
      refusedDates: ["2026-05-01"],
    })
    expect(await importFile(ana, file)).toMatchObject({ waterLogs: 2 })

    const { waterLogs } = await exportFile(ana)

    expect(waterLogs.map(({ amountMl, date }) => [date, amountMl])).toEqual([
      ["2026-05-01", 300],
      ["2026-05-02", 300],
      ["2026-05-02", -500],
      ["2026-05-02", 200],
    ])
  })

  it("brings back a water log deleted after the export", async () => {
    const { ana, exportFile, importFile, record, send } = setup()

    await record(ana)

    const file = await exportFile(ana)

    await send("DELETE", ana, "/api/water/logs/removal")
    await send("DELETE", ana, "/api/water/logs/bottle")

    expect(await importFile(ana, file)).toMatchObject({ waterLogs: 2 })
    expect(await exportFile(ana)).toEqual(file)
  })

  it("accepts a file with empty lists and writes nothing", async () => {
    const { ana, importFile } = setup()

    expect(await importFile(ana, fileWith())).toEqual({
      measurements: 0,
      goals: 0,
      waterLogs: 0,
    })
  })

  it("leaves the account unchanged when the write fails", async () => {
    const { ana, exportFile, record, send, sqlite } = setup()

    await record(ana)

    const before = await exportFile(ana)

    sqlite.exec(
      "CREATE TRIGGER fail_water BEFORE INSERT ON water_logs BEGIN SELECT RAISE(ABORT, 'disk full'); END",
    )
    vi.spyOn(console, "error").mockImplementation(() => {})

    const response = await send(
      "POST",
      ana,
      "/api/import/json",
      fileWith({
        goals: [{ ...GOAL, startDate: "2026-01-01", endDate: "2026-02-01" }],
        measurements: [{ ...MEASUREMENT, weightKg: 99 }],
        waterLogs: [LOG],
      }),
    )

    expect(response.status).toBe(500)
    expect(await exportFile(ana)).toEqual(before)
  })

  it("imports years of daily data, more than fits one statement", async () => {
    const { ana, exportFile, importFile, preview } = setup()
    const dates = Array.from({ length: 5 * 365 }, (_, index) =>
      new Date(Date.UTC(2021, 0, 1 + index)).toISOString().slice(0, 10),
    )
    const file = fileWith({
      measurements: dates.map((date) => ({
        ...MEASUREMENT,
        date,
        jointPain: { neck: 2 },
        notes: "Uma nota comum do dia, com acentuação. ".repeat(5).trim(),
      })),
      waterLogs: dates.flatMap((date) =>
        Array.from({ length: 8 }, (_, index) => ({
          ...LOG,
          id: `${date}-${index}`,
          date,
          loggedAt: `${date}T1${index}:00:00.000Z`,
        })),
      ),
    })

    expect(await preview(ana, file)).toMatchObject({
      measurements: { created: 1825 },
      waterLogs: { created: 14600 },
    })
    expect(await importFile(ana, file)).toEqual({
      measurements: 1825,
      goals: 0,
      waterLogs: 14600,
    })
    expect({ ...(await exportFile(ana)), exportedAt: "" }).toEqual({
      ...file,
      exportedAt: "",
    })
  })

  it("requires a session", async () => {
    const { send } = setup()

    for (const path of ["/api/import/json", "/api/import/json/preview"]) {
      expect((await send("POST", "", path, fileWith())).status).toBe(401)
    }
  })
})

describe("a file the import refuses", () => {
  it.each<[string, unknown, string, object | undefined]>([
    ["not JSON", undefined, "ACCOUNT_FILE_UNREADABLE", undefined],
    ["other JSON", [1, 2], "ACCOUNT_FILE_UNREADABLE", undefined],
    [
      "an unknown version",
      { ...fileWith(), version: 2 },
      "ACCOUNT_FILE_VERSION_UNSUPPORTED",
      { version: 2 },
    ],
    [
      "a missing field",
      { ...fileWith(), exportedAt: undefined },
      "ACCOUNT_FILE_INVALID",
      { path: "exportedAt" },
    ],
    [
      "an unknown field",
      fileWith({ goals: [{ ...GOAL, color: "red" } as typeof GOAL] }),
      "ACCOUNT_FILE_INVALID",
      { path: "goals[0].color" },
    ],
    [
      "a value out of range",
      fileWith({
        measurements: [
          MEASUREMENT,
          { ...MEASUREMENT, date: "2026-05-02", weightKg: 999 },
        ],
      }),
      "ACCOUNT_FILE_INVALID",
      { path: "measurements[1].weightKg" },
    ],
    [
      "a date that doesn't exist",
      fileWith({ waterLogs: [{ ...LOG, date: "2026-02-30" }] }),
      "ACCOUNT_FILE_INVALID",
      { path: "waterLogs[0].date" },
    ],
    [
      "a joint pain level out of range",
      fileWith({ measurements: [{ ...MEASUREMENT, jointPain: { neck: 9 } }] }),
      "ACCOUNT_FILE_INVALID",
      { path: "measurements[0].jointPain.neck" },
    ],
    [
      "a goal that breaks the goal rules",
      fileWith({ goals: [{ ...GOAL, toleranceKg: null, type: "maintain" }] }),
      "ACCOUNT_FILE_INVALID",
      { path: "goals[0].toleranceKg" },
    ],
    [
      "a goal that ends before it starts",
      fileWith({ goals: [{ ...GOAL, endDate: "2026-04-30" }] }),
      "ACCOUNT_FILE_INVALID",
      { path: "goals[0].endDate" },
    ],
    [
      "a repeated day",
      fileWith({ measurements: [MEASUREMENT, MEASUREMENT] }),
      "ACCOUNT_FILE_INVALID",
      { path: "measurements[1].date" },
    ],
    [
      "a repeated water log",
      fileWith({ waterLogs: [LOG, LOG] }),
      "ACCOUNT_FILE_INVALID",
      { path: "waterLogs[1].id" },
    ],
    [
      "overlapping goals",
      fileWith({
        goals: [
          { ...GOAL, startDate: "2026-02-01", endDate: "2026-03-01" },
          { ...GOAL, startDate: "2026-01-01", endDate: "2026-02-01" },
        ],
      }),
      "ACCOUNT_FILE_GOALS_OVERLAP",
      { date: "2026-02-01" },
    ],
    [
      "two active goals",
      fileWith({ goals: [GOAL, { ...GOAL, startDate: "2026-06-01" }] }),
      "ACCOUNT_FILE_GOALS_OVERLAP",
      { date: "2026-06-01" },
    ],
  ])("has %s", async (_name, file, code, params) => {
    const { ana, exportFile, send } = setup()

    for (const route of [
      "POST /api/import/json/preview",
      "POST /api/import/json",
    ] as const) {
      const error = await readBody(
        await send("POST", ana, route.replace("POST ", ""), file),
        route,
        400,
      )

      expect(error.code).toBe(code)
      expect(error.params).toEqual(params)
    }

    expect(await exportFile(ana)).toMatchObject({
      goals: [],
      measurements: [],
      waterLogs: [],
    })
  })
})
