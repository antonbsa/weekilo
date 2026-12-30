import { getTableColumns, sql, type SQL } from "drizzle-orm"
import type { SQLiteTable } from "drizzle-orm/sqlite-core"

import type {
  AccountFileGoal,
  AccountFileMeasurement,
  AccountFileWaterLog,
} from "@contracts/account-file"
import { recordedJointPain } from "@domain/joints"
import { createDb, type Db, excluded } from "../client"
import { goals, measurementJointPain, measurements, waterLogs } from "../schema"

/** The lists of an account file, already validated: no repeated date or log id, and no overlapping goals. */
export type AccountData = {
  measurements: AccountFileMeasurement[]
  goals: AccountFileGoal[]
  waterLogs: AccountFileWaterLog[]
}

type AccountDataRepositoryOptions = {
  createId?: () => string
  now?: () => Date
}

/** Every column but the owner, so a new one can't be forgotten here. */
type ImportedRow<Table extends SQLiteTable> = Required<
  Omit<Table["$inferInsert"], "userId">
>

/** Below D1's 2 MB limit for a bound string, whose UTF-8 form takes up to 3 bytes per character. */
const MAX_JSON_LENGTH = 600_000

/** An open end, later than any date. */
const NO_END = "9999-12-31"

/** Writes a whole account file into one user's account. Rows travel as JSON strings, one bound parameter for thousands of them. */
export class AccountDataRepository {
  private readonly createId: () => string
  private readonly db: Db
  private readonly now: () => Date

  constructor(
    d1: D1Database,
    private readonly userId: string,
    options: AccountDataRepositoryOptions = {},
  ) {
    this.db = createDb(d1)
    this.createId = options.createId ?? (() => crypto.randomUUID())
    this.now = options.now ?? (() => new Date())
  }

  /** The start dates of the goals `import` would ignore, because the account has a goal in part of their period. */
  async overlappingGoalStarts(data: AccountData): Promise<Set<string>> {
    const starts = new Set<string>()

    for (const json of this.goalChunks(data)) {
      const rows = await this.db.all<{ startDate: string }>(
        sql`SELECT item.value ->> 'startDate' AS startDate FROM json_each(${json}) AS item WHERE ${this.overlapsStoredGoal()}`,
      )

      rows.forEach((row) => starts.add(row.startDate))
    }

    return starts
  }

  /** The dates with logs the account doesn't have: how many, and whether `import` would refuse them because the date's total would fall below 0. */
  async newWaterDates(
    data: AccountData,
  ): Promise<{ count: number; date: string; isRefused: boolean }[]> {
    const dates = []

    for (const json of this.waterChunks(data)) {
      const rows = await this.db.all<{
        count: number
        date: string
        refused: number
      }>(
        sql`${this.newLogs(json)} SELECT date, count, refused FROM days ORDER BY date`,
      )

      dates.push(
        ...rows.map(({ count, date, refused }) => ({
          count,
          date,
          isRefused: refused === 1,
        })),
      )
    }

    return dates
  }

  /** Writes the data in one D1 batch (a transaction), so a failure leaves the account untouched. The conflict rules run inside the write, and the counts are what it added. */
  async import(
    data: AccountData,
  ): Promise<{ goals: number; waterLogs: number }> {
    const measurementWrites = this.measurementChunks(data).flatMap((json) =>
      this.replaceMeasurements(json),
    )
    const goalWrites = this.goalChunks(data).map((json) =>
      this.db
        .insert(goals)
        .select(
          sql`SELECT ${this.valuesOf(goals, "item.value")} FROM json_each(${json}) AS item WHERE NOT ${this.overlapsStoredGoal()}`,
        ),
    )
    const waterWrites = this.waterChunks(data).map((json) =>
      this.db
        .insert(waterLogs)
        .select(
          sql`${this.newLogs(json)} SELECT ${this.valuesOf(waterLogs, "fresh.log")} FROM fresh WHERE fresh.date NOT IN (SELECT days.date FROM days WHERE days.refused)`,
        ),
    )
    const [first, ...rest] = [
      ...measurementWrites,
      ...goalWrites,
      ...waterWrites,
    ]

    if (!first) {
      return { goals: 0, waterLogs: 0 }
    }

    const results = await this.db.batch([first, ...rest])
    const changes = (from: number, count: number) =>
      results
        .slice(from, from + count)
        .reduce((total, result) => total + result.meta.changes, 0)

    return {
      goals: changes(measurementWrites.length, goalWrites.length),
      waterLogs: changes(
        measurementWrites.length + goalWrites.length,
        waterWrites.length,
      ),
    }
  }

  /** A day in the file replaces every value of the account's day, which keeps its id. */
  private replaceMeasurements(json: string) {
    const replaced = Object.entries(getTableColumns(measurements)).filter(
      ([key]) => !["id", "userId", "date"].includes(key),
    )
    // CROSS JOIN keeps the file as the outer loop; SQLite would otherwise read the whole file once per stored day.
    const owned = sql`${measurements.userId} = ${this.userId} AND ${measurements.date} = item.value ->> 'date'`

    return [
      this.db
        .insert(measurements)
        // Without a WHERE, SQLite reads the ON CONFLICT as part of a join.
        .select(
          sql`SELECT ${this.valuesOf(measurements, "item.value")} FROM json_each(${json}) AS item WHERE true`,
        )
        .onConflictDoUpdate({
          target: [measurements.userId, measurements.date],
          set: Object.fromEntries(
            replaced.map(([key, column]) => [key, excluded(column)]),
          ),
        }),
      this.db
        .delete(measurementJointPain)
        .where(
          sql`${measurementJointPain.measurementId} IN (SELECT ${measurements.id} FROM json_each(${json}) AS item CROSS JOIN ${measurements} ON ${owned})`,
        ),
      this.db
        .insert(measurementJointPain)
        .select(
          sql`SELECT ${measurements.id}, pain.key, pain.value FROM json_each(${json}) AS item CROSS JOIN json_each(item.value, '$.jointPain') AS pain CROSS JOIN ${measurements} ON ${owned}`,
        ),
    ]
  }

  /** Whether the user has a goal in part of the period of the goal in `item`. */
  private overlapsStoredGoal() {
    return sql`EXISTS (SELECT 1 FROM ${goals} WHERE ${goals.userId} = ${this.userId} AND ${goals.startDate} <= coalesce(item.value ->> 'endDate', ${NO_END}) AND coalesce(${goals.endDate}, ${NO_END}) >= item.value ->> 'startDate')`
  }

  /** `fresh` has the logs whose id the user doesn't have, and `days` their dates, `refused` when the total would fall below 0. */
  private newLogs(json: string) {
    const isStored = sql`EXISTS (SELECT 1 FROM ${waterLogs} WHERE ${waterLogs.userId} = ${this.userId} AND ${waterLogs.id} = item.value ->> 'id')`
    const storedMl = sql`(SELECT coalesce(sum(${waterLogs.amountMl}), 0) FROM ${waterLogs} WHERE ${waterLogs.userId} = ${this.userId} AND ${waterLogs.date} = fresh.date)`

    return sql`WITH fresh AS (
      SELECT item.value AS log, item.value ->> 'date' AS date
      FROM json_each(${json}) AS item
      WHERE NOT ${isStored}
    ), days AS (
      SELECT fresh.date AS date, count(*) AS count, sum(fresh.log ->> 'amountMl') + ${storedMl} < 0 AS refused
      FROM fresh
      GROUP BY fresh.date
    )`
  }

  /** The value of each column of `table`, in the order Drizzle inserts them, read from the JSON object in `source`. */
  private valuesOf(table: SQLiteTable, source: string): SQL {
    return sql.join(
      Object.keys(getTableColumns(table)).map((key) =>
        key === "userId"
          ? sql`${this.userId}`
          : sql.raw(`${source} ->> '${key}'`),
      ),
      sql`, `,
    )
  }

  private measurementChunks(data: AccountData) {
    return toJsonChunks(
      data.measurements.map((measurement) => {
        const row: ImportedRow<typeof measurements> = {
          ...measurement,
          id: this.createId(),
          offProtocol: measurement.offProtocol ? 1 : null,
          sick: measurement.sick ? 1 : null,
        }

        return [{ ...row, jointPain: recordedJointPain(measurement.jointPain) }]
      }),
    )
  }

  private goalChunks(data: AccountData) {
    const timestamp = this.now().toISOString()

    return toJsonChunks(
      data.goals.map((goal) => {
        const row: ImportedRow<typeof goals> = {
          ...goal,
          id: this.createId(),
          createdAt: timestamp,
          updatedAt: timestamp,
        }

        return [row]
      }),
    )
  }

  /** Keeps a date's logs in one statement, since the total is checked for all of them together. */
  private waterChunks(data: AccountData) {
    const createdAt = this.now().toISOString()
    const byDate = new Map<string, ImportedRow<typeof waterLogs>[]>()

    for (const log of data.waterLogs) {
      const logs = byDate.get(log.date) ?? []

      logs.push({ ...log, createdAt })
      byDate.set(log.date, logs)
    }

    return toJsonChunks([...byDate.values()])
  }
}

/** JSON arrays with the rows of every group, each below the size limit and with no group split between two. */
function toJsonChunks(groups: object[][]): string[] {
  const chunks: string[][] = []
  let length = Number.POSITIVE_INFINITY

  for (const group of groups) {
    const json = group.map((row) => JSON.stringify(row)).join(",")

    if (length + json.length > MAX_JSON_LENGTH) {
      chunks.push([])
      length = 0
    }

    chunks.at(-1)!.push(json)
    length += json.length + 1
  }

  return chunks.map((chunk) => `[${chunk.join(",")}]`)
}
