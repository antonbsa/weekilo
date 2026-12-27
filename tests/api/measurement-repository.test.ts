import { describe, expect, it } from "vitest"

import { MeasurementRepository } from "../../apps/api/src/db/repositories/measurements"
import { createTestEnv } from "./test-env"

describe("MeasurementRepository", () => {
  it("creates a measurement", async () => {
    const db = createDb()
    const repository = createRepository(db)

    const measurement = await repository.create({
      date: "2026-06-09",
      weightKg: 72.9,
    })

    expect(measurement).toEqual({
      id: "measurement-1",
      date: "2026-06-09",
      weightKg: 72.9,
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
      createdAt: "2026-06-10T12:00:00.000Z",
      updatedAt: "2026-06-10T12:00:00.000Z",
    })
    expect(await repository.getByDate("2026-06-09")).toEqual(measurement)
  })

  it("updates a measurement by date", async () => {
    const db = createDb()
    let now = "2026-06-10T12:00:00.000Z"
    const repository = createRepository(db, {
      now: () => new Date(now),
    })

    await repository.create({
      date: "2026-06-09",
      weightKg: 72.9,
      bodyFatPercentage: 14.46,
    })

    now = "2026-06-11T12:00:00.000Z"

    const updated = await repository.updateByDate("2026-06-09", {
      weightKg: 73.1,
      musclePercentage: 43.72,
      restingMetabolismKcal: 1700,
    })

    expect(updated).toEqual({
      id: "measurement-1",
      date: "2026-06-09",
      weightKg: 73.1,
      bodyFatPercentage: null,
      musclePercentage: 43.72,
      restingMetabolismKcal: 1700,
      waistCm: null,
      sleepHours: null,
      disposition: null,
      energy: null,
      alcohol: null,
      offProtocol: null,
      sick: null,
      jointPain: {},
      notes: null,
      createdAt: "2026-06-10T12:00:00.000Z",
      updatedAt: "2026-06-11T12:00:00.000Z",
    })
  })

  it("returns null when updating a missing date", async () => {
    const repository = createRepository(createDb())

    await expect(
      repository.updateByDate("2026-06-09", {
        weightKg: 72.9,
      }),
    ).resolves.toBeNull()
  })

  it("round-trips the body-state fields, storing flags as 1 or NULL", async () => {
    const db = createDb()
    const repository = createRepository(db)
    const created = await repository.create({
      date: "2026-06-09",
      weightKg: 72.9,
      alcohol: 3,
      energy: 1,
      offProtocol: true,
      sick: false,
    })

    expect(created).toMatchObject({
      alcohol: 3,
      energy: 1,
      offProtocol: true,
      sick: null,
    })
    expect(await repository.getByDate("2026-06-09")).toEqual(created)
    expect(db.measurementRows(USER_ID)[0]).toMatchObject({
      alcohol: 3,
      energy: 1,
      off_protocol: 1,
      sick: null,
    })

    const updated = await repository.updateByDate("2026-06-09", {
      weightKg: 73,
      energy: 4,
      offProtocol: false,
      sick: true,
    })

    expect(updated).toMatchObject({
      alcohol: null,
      energy: 4,
      offProtocol: null,
      sick: true,
    })
    expect((await repository.list())[0]).toEqual(updated)
  })

  it("lists each measurement with its own joints", async () => {
    const db = createDb()
    const repository = createRepository(db)

    await repository.create({
      date: "2026-06-08",
      weightKg: 72,
      jointPain: { neck: 1 },
    })
    await repository.create({ date: "2026-06-09", weightKg: 72 })
    await repository.create({
      date: "2026-06-10",
      weightKg: 72,
      jointPain: { kneeLeft: 5, kneeRight: 4 },
    })

    expect(
      (await repository.list({ order: "asc" })).map((m) => m.jointPain),
    ).toEqual([{ neck: 1 }, {}, { kneeLeft: 5, kneeRight: 4 }])
    expect(
      (await repository.list({ limit: 1, order: "desc" }))[0]?.jointPain,
    ).toEqual({ kneeLeft: 5, kneeRight: 4 })
  })

  it("lists measurements with date filters and pagination", async () => {
    const repository = createRepository(createDb())

    await repository.create({
      date: "2026-06-07",
      weightKg: 71.8,
    })
    await repository.create({
      date: "2026-06-08",
      weightKg: 72.1,
    })
    await repository.create({
      date: "2026-06-09",
      weightKg: 72.9,
    })
    await repository.create({
      date: "2026-06-10",
      weightKg: 73.2,
    })

    const measurements = await repository.list({
      from: "2026-06-08",
      limit: 1,
      offset: 1,
      to: "2026-06-10",
    })

    expect(measurements.map((measurement) => measurement.date)).toEqual([
      "2026-06-09",
    ])
  })

  it("skips rows with an offset and no limit", async () => {
    const repository = createRepository(createDb())

    for (const date of ["2026-06-08", "2026-06-09", "2026-06-10"]) {
      await repository.create({ date, weightKg: 72 })
    }

    const measurements = await repository.list({ offset: 1, order: "asc" })

    expect(measurements.map((measurement) => measurement.date)).toEqual([
      "2026-06-09",
      "2026-06-10",
    ])
  })
})

const USER_ID = "user-a"

function createDb() {
  const testEnv = createTestEnv()

  testEnv.createUser(USER_ID)

  return testEnv
}

function createRepository(
  db: ReturnType<typeof createDb>,
  options: {
    now?: () => Date
  } = {},
): MeasurementRepository {
  return new MeasurementRepository(db.env.DB, USER_ID, {
    createId: createSequentialId(),
    now: options.now ?? (() => new Date("2026-06-10T12:00:00.000Z")),
  })
}

function createSequentialId(): () => string {
  let currentId = 0

  return () => {
    currentId += 1

    return `measurement-${currentId}`
  }
}
