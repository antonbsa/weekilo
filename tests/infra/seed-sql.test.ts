import { describe, expect, it } from "vitest"

import { GoalRepository } from "../../apps/api/src/db/repositories/goals"
import { MeasurementRepository } from "../../apps/api/src/db/repositories/measurements"
import { UserRepository } from "../../apps/api/src/db/repositories/users"
import { WaterContainerRepository } from "../../apps/api/src/db/repositories/water-containers"
import { WaterLogRepository } from "../../apps/api/src/db/repositories/water-logs"
import { addDays } from "../../domain/date"
import { validateGoalAgainstStart, validateGoalInput } from "../../domain/goal"
import { goalProgress } from "../../domain/goal-progress"
import {
  DEFAULT_MEASUREMENT_FIELDS,
  OPTIONAL_MEASUREMENT_FIELDS,
} from "../../domain/measurement-fields"
import { parseSeedOptions } from "../../infra/scripts/local-db/dates"
import { buildDefaultSeedMeasurements } from "../../infra/scripts/local-db/seed-data"
import {
  buildDefaultSeedData,
  buildResetSql,
  buildSeedSql,
} from "../../infra/scripts/local-db/seed-sql"
import { createSqliteD1 } from "../api/sqlite-d1"

const now = new Date(2026, 5, 11, 12)
const seedSql = seedSqlFor(now)

function seedSqlFor(today: Date, previousWeeks?: number) {
  return buildSeedSql(buildDefaultSeedData(today, previousWeeks, today), today)
}

function countByOwner(sqlite: ReturnType<typeof createSqliteD1>["sqlite"]) {
  return sqlite
    .prepare(
      "SELECT user_id, COUNT(*) AS count FROM measurements GROUP BY user_id",
    )
    .all()
}

describe("local seed SQL", () => {
  it("creates the dev user once and attaches every seeded row to it", () => {
    const { sqlite } = createSqliteD1()

    sqlite.exec(seedSql)
    sqlite.exec(seedSql)

    expect(
      sqlite
        .prepare(
          "SELECT provider, provider_user_id, user_id FROM user_identities",
        )
        .all(),
    ).toEqual([
      { provider: "dev", provider_user_id: "dev", user_id: "dev-seed-user" },
    ])
    expect(countByOwner(sqlite)).toEqual([
      { count: expect.any(Number), user_id: "dev-seed-user" },
    ])
  })

  it("gives the dev user it creates a height, so seeded BMI shows", () => {
    const { sqlite } = createSqliteD1()

    sqlite.exec(seedSql)

    expect(sqlite.prepare("SELECT height_cm FROM users").all()).toEqual([
      { height_cm: 180 },
    ])
  })

  it("attaches the rows to a dev user that dev-login already created", () => {
    const { sqlite } = createSqliteD1()

    sqlite.exec(`
      INSERT INTO users (id, display_name, created_at, updated_at) VALUES ('from-dev-login', 'Dev', 't', 't');
      INSERT INTO user_identities (provider, provider_user_id, user_id, created_at) VALUES ('dev', 'dev', 'from-dev-login', 't');
    `)
    sqlite.exec(seedSql)

    expect(sqlite.prepare("SELECT id FROM users").all()).toEqual([
      { id: "from-dev-login" },
    ])
    expect(countByOwner(sqlite)).toEqual([
      { count: expect.any(Number), user_id: "from-dev-login" },
    ])
  })

  it("leaves another user's measurement on a seeded date alone", () => {
    const { sqlite } = createSqliteD1()

    sqlite.exec(`
      INSERT INTO users (id, display_name, created_at, updated_at) VALUES ('ana', 'Ana', 't', 't');
      INSERT INTO measurements (id, user_id, date, weight_kg, created_at, updated_at) VALUES ('ana-1', 'ana', '2026-06-11', 55, 't', 't');
    `)
    sqlite.exec(seedSql)

    expect(
      sqlite
        .prepare("SELECT weight_kg FROM measurements WHERE id = 'ana-1'")
        .get(),
    ).toEqual({ weight_kg: 55 })
  })

  it("fills waist, sleep and disposition, leaving them empty on the missing-values record", () => {
    const { sqlite } = createSqliteD1()
    const select =
      "SELECT waist_cm, sleep_hours, disposition FROM measurements WHERE date = ?"

    sqlite.exec(seedSql)

    const regular = sqlite.prepare(select).get("2026-06-10") as {
      waist_cm: number | null
      sleep_hours: number | null
      disposition: number | null
    }
    expect(regular.waist_cm).not.toBeNull()
    expect(regular.sleep_hours).not.toBeNull()
    expect(Number.isInteger(regular.disposition)).toBe(true)
    expect(regular.disposition).toBeGreaterThanOrEqual(1)
    expect(regular.disposition).toBeLessThanOrEqual(5)
    expect(sqlite.prepare(select).get("2026-06-09")).toEqual({
      waist_cm: null,
      sleep_hours: null,
      disposition: null,
    })
  })

  it("fills the new columns on seed rows that already exist without them", () => {
    const { sqlite } = createSqliteD1()

    sqlite.exec(seedSql)
    sqlite.exec(
      "UPDATE measurements SET waist_cm = NULL, sleep_hours = NULL, disposition = NULL",
    )
    sqlite.exec(seedSql)

    expect(
      sqlite
        .prepare(
          "SELECT COUNT(*) AS count FROM measurements WHERE waist_cm IS NULL",
        )
        .get(),
    ).toEqual({ count: 1 })
  })
})

describe("dev user settings", () => {
  const getUser = (d1: D1Database, id = "dev-seed-user") =>
    new UserRepository(d1).getById(id)

  it("turns on every measurement field and Water with its containers", async () => {
    const { d1, sqlite } = createSqliteD1()

    sqlite.exec(seedSql)
    sqlite.exec(seedSql)

    expect(await getUser(d1)).toMatchObject({
      measurementFields: OPTIONAL_MEASUREMENT_FIELDS,
      waterEnabled: true,
      waterTargetMl: 2500,
      waterStopTime: "21:00",
    })
    expect(
      await new WaterContainerRepository(d1, "dev-seed-user").list(),
    ).toEqual([
      {
        id: "dev-seed:container",
        name: "Garrafa",
        capacityMl: 500,
        isDefault: true,
      },
      {
        id: "dev-seed:container-mini",
        name: "Mini",
        capacityMl: 250,
        isDefault: false,
      },
      {
        id: "dev-seed:container-jumbo",
        name: "Jumbo",
        capacityMl: 1000,
        isDefault: false,
      },
    ])
  })

  it("turns them on for a dev user that dev-login already created, and for nobody else", async () => {
    const { d1, sqlite } = createSqliteD1()

    sqlite.exec(`
      INSERT INTO users (id, display_name, created_at, updated_at) VALUES ('from-dev-login', 'Dev', 't', 't'), ('ana', 'Ana', 't', 't');
      INSERT INTO user_identities (provider, provider_user_id, user_id, created_at) VALUES ('dev', 'dev', 'from-dev-login', 't');
    `)
    sqlite.exec(seedSql)

    expect(await getUser(d1, "from-dev-login")).toMatchObject({
      measurementFields: OPTIONAL_MEASUREMENT_FIELDS,
      waterEnabled: true,
    })
    expect(await getUser(d1, "ana")).toMatchObject({
      measurementFields: DEFAULT_MEASUREMENT_FIELDS,
      waterEnabled: false,
    })
  })

  it("keeps the choices made in Settings when seeding again", async () => {
    const { d1, sqlite } = createSqliteD1()

    sqlite.exec(seedSql)
    await new UserRepository(d1).updateProfile("dev-seed-user", {
      measurementFields: ["waistCm"],
      waterEnabled: false,
    })
    sqlite.exec(seedSql)

    expect(await getUser(d1)).toMatchObject({
      measurementFields: ["waistCm"],
      waterEnabled: false,
    })
  })
})

describe("seeded events", () => {
  async function seededMeasurements() {
    const { d1, sqlite } = createSqliteD1()

    sqlite.exec(seedSql)

    return new MeasurementRepository(d1, "dev-seed-user").list()
  }

  it("records alcohol, joint pain, off-protocol weigh-ins and notes", async () => {
    const measurements = await seededMeasurements()

    expect(new Set(measurements.map(({ alcohol }) => alcohol))).toEqual(
      new Set([null, 0, 1, 2, 3]),
    )
    expect(
      new Set(measurements.flatMap(({ jointPain }) => Object.keys(jointPain))),
    ).toEqual(new Set(["kneeRight", "lowerBack"]))
    expect(measurements.some(({ offProtocol }) => offProtocol)).toBe(true)
    expect(measurements.some(({ notes }) => notes !== null)).toBe(true)
  })

  it("never records energy or sick, so their empty states show", async () => {
    for (const { energy, sick } of await seededMeasurements()) {
      expect({ energy, sick }).toEqual({ energy: null, sick: null })
    }
  })

  it("replaces the joint pain when seeding again in another week", async () => {
    const { d1, sqlite } = createSqliteD1()
    const nextWeek = seedSqlFor(new Date(2026, 5, 18, 12))
    const fresh = createSqliteD1()

    sqlite.exec(seedSql)
    sqlite.exec(nextWeek)
    fresh.sqlite.exec(nextWeek)

    const jointPain = async (db: D1Database) =>
      (await new MeasurementRepository(db, "dev-seed-user").list())
        .filter(({ date }) => date >= "2026-03-16")
        .map(({ date, jointPain }) => ({ date, jointPain }))

    expect(await jointPain(d1)).toEqual(await jointPain(fresh.d1))
  })
})

describe("seeded goals", () => {
  // Monday to Sunday: the averages, and so the pace, move through the week.
  const days = Array.from(
    { length: 7 },
    (_, index) => new Date(2026, 5, 8 + index, 12),
  )

  it.each(days)("shows every pace status at once on %s", async (today) => {
    const { d1, sqlite } = createSqliteD1()

    sqlite.exec(seedSqlFor(today))

    const goal = await new GoalRepository(d1, "dev-seed-user").getActive()
    const measurements = await new MeasurementRepository(
      d1,
      "dev-seed-user",
    ).list()
    const { secondary, weight } = goalProgress(
      measurements,
      goal,
      `2026-06-${String(today.getDate()).padStart(2, "0")}`,
    )

    expect(
      [weight, ...secondary].map(({ metric, status }) => [metric, status]),
    ).toEqual([
      ["weight", "on_pace"],
      ["bodyFat", "ahead"],
      ["muscle", "behind"],
      ["waist", "on_pace"],
    ])
  })

  it("follows a goal that ended the day before", async () => {
    const { d1, sqlite } = createSqliteD1()

    sqlite.exec(seedSql)

    const [previous, active, ...others] = await new GoalRepository(
      d1,
      "dev-seed-user",
    ).list()

    expect(others).toEqual([])
    expect(active.endDate).toBeNull()
    expect(previous.endDate).toBe(addDays(active.startDate, -1))
  })

  it.each([1, 8, 9, 13, 26])(
    "seeds goals the app would accept with %i weeks of history",
    (previousWeeks) => {
      const { goals, measurements } = buildDefaultSeedData(now, previousWeeks)

      for (const goal of goals) {
        expect(goal.startDate >= measurements[0].date).toBe(true)
        expect(validateGoalInput(goal, "2026-06-11")).toMatchObject({
          ok: true,
        })
        expect(
          validateGoalAgainstStart(goal, {
            weightKg: goal.startWeightKg,
            bodyFatPercentage: goal.startBodyFatPercentage,
            musclePercentage: goal.startMusclePercentage,
            waistCm: goal.startWaistCm,
          }),
        ).toMatchObject({ ok: true })
      }
    },
  )

  it("keeps the goals the dev user already has, ended ones included", async () => {
    const { d1, sqlite } = createSqliteD1()

    sqlite.exec(seedSql)
    sqlite.exec("DELETE FROM goals WHERE end_date IS NULL")
    sqlite.exec(seedSql)

    expect(await new GoalRepository(d1, "dev-seed-user").getActive()).toBeNull()
  })
})

describe("seeded water", () => {
  it("logs every past day and only the drinks already past today", async () => {
    const { d1, sqlite } = createSqliteD1()

    sqlite.exec(seedSqlFor(new Date(2026, 5, 11, 9)))

    const totals = await new WaterLogRepository(
      d1,
      "dev-seed-user",
    ).totalsPerDate()

    expect(totals).toHaveLength(13 * 7 + 4)
    expect(totals.at(-1)).toEqual({ date: "2026-06-11", totalMl: 500 })
    expect(
      totals
        .slice(0, -1)
        .every(({ totalMl }) => totalMl >= 1500 && totalMl <= 3000),
    ).toBe(true)
  })

  it("adds nothing to a day that already has a log", async () => {
    const { d1, sqlite } = createSqliteD1()
    const logs = new WaterLogRepository(d1, "dev-seed-user")

    sqlite.exec(seedSql)
    sqlite.exec("DELETE FROM water_logs WHERE date = '2026-06-11'")
    await logs.putOnce({
      id: "mine",
      amountMl: 300,
      loggedAt: now.toISOString(),
      date: "2026-06-11",
    })
    sqlite.exec(seedSql)

    expect((await logs.summaryByDate("2026-06-11")).totalMl).toBe(300)
  })
})

describe("reset", () => {
  it("brings back every default for the dev user, keeping the session and other users' settings", async () => {
    const { d1, sqlite } = createSqliteD1()
    const users = new UserRepository(d1)

    sqlite.exec(seedSql)
    const seeded = await users.getById("dev-seed-user")

    sqlite.exec(`
      INSERT INTO users (id, display_name, height_cm, water_enabled, water_target_ml, created_at, updated_at) VALUES ('ana', 'Ana', 165, 1, 2000, 't', 't');
      INSERT INTO sessions (id_hash, user_id, expires_at, max_expires_at, created_at) VALUES ('hash', 'dev-seed-user', 't', 't', 't');
      DELETE FROM water_containers WHERE is_default = 0;
      DELETE FROM water_logs;
      UPDATE goals SET target_weight_kg = 60;
    `)
    await users.updateProfile("dev-seed-user", {
      heightCm: 170,
      measurementFields: ["waistCm"],
      waterEnabled: false,
      weightUnit: "lb",
    })
    sqlite.exec(buildResetSql())
    sqlite.exec(seedSql)

    expect(await users.getById("dev-seed-user")).toEqual(seeded)
    expect(
      await new GoalRepository(d1, "dev-seed-user").getActive(),
    ).toMatchObject({ targetWeightKg: 70 })
    expect(
      await new WaterContainerRepository(d1, "dev-seed-user").list(),
    ).toHaveLength(3)
    expect(
      await new WaterLogRepository(d1, "dev-seed-user").summaryByDate(
        "2026-06-11",
      ),
    ).toMatchObject({ totalMl: 1000 })
    expect(
      sqlite.prepare("SELECT COUNT(*) AS count FROM sessions").get(),
    ).toEqual({ count: 1 })
    expect(await users.getById("ana")).toMatchObject({
      heightCm: 165,
      waterTargetMl: 2000,
    })
  })
})

describe("seed history length", () => {
  const today = new Date("2026-06-11T12:00:00Z")

  it("covers at least 90 days by default and seeds N weeks with previousWeeks", () => {
    const count = (weeks?: number) =>
      buildDefaultSeedMeasurements(today, weeks).length

    expect(count()).toBe(13 * 7 + 4)
    expect(count(9)).toBe(9 * 7 + 4)
  })

  it("seeds one row per day with no duplicate dates", () => {
    const dates = buildDefaultSeedMeasurements(today, 9).map(
      (measurement) => measurement.date,
    )

    expect(new Set(dates).size).toBe(dates.length)
    expect(dates[0]).toBe("2026-04-06")
    expect(dates.at(-1)).toBe("2026-06-11")
  })

  it("parses --today and --weeks and rejects anything else", () => {
    expect(
      parseSeedOptions(["--today", "2026-06-11", "--weeks", "9"]).previousWeeks,
    ).toBe(9)
    expect(parseSeedOptions([]).previousWeeks).toBe(13)
    expect(() => parseSeedOptions(["--weeks", "0"])).toThrow()
    expect(() => parseSeedOptions(["--months", "2"])).toThrow()
  })
})
