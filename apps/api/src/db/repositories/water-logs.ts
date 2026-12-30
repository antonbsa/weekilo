import { and, asc, eq, exists, gte, lte, type SQL, sql } from "drizzle-orm"

import type { WaterLog } from "@contracts/water"
import { columnsWithout, createDb, type Db } from "../client"
import { waterLogs } from "../schema"

type WaterLogRepositoryOptions = {
  now?: () => Date
}

const logColumns = columnsWithout(waterLogs, "userId", "createdAt")

/** One user's water logs; every statement is scoped to that user. */
export class WaterLogRepository {
  private readonly db: Db
  private readonly now: () => Date

  constructor(
    d1: D1Database,
    private readonly userId: string,
    options: WaterLogRepositoryOptions = {},
  ) {
    this.db = createDb(d1)
    this.now = options.now ?? (() => new Date())
  }

  /** Stores the log unless the id already exists, and returns the stored one: a replay changes nothing, not even the local date. Null when it would take the date's total below 0. */
  async putOnce(log: WaterLog): Promise<WaterLog | null> {
    const day = this.dayTotal(log.date)

    await this.db
      .insert(waterLogs)
      .select(
        this.db
          .select({
            id: sql<string>`${log.id}`.as("id"),
            userId: sql<string>`${this.userId}`.as("user_id"),
            amountMl: sql<number>`${log.amountMl}`.as("amount_ml"),
            loggedAt: sql<string>`${log.loggedAt}`.as("logged_at"),
            date: sql<string>`${log.date}`.as("date"),
            createdAt: sql<string>`${this.now().toISOString()}`.as(
              "created_at",
            ),
            containerName: sql<string | null>`${log.containerName ?? null}`.as(
              "container_name",
            ),
          })
          .from(day)
          .where(allowsChange(day.totalMl, log.amountMl)),
      )
      .onConflictDoNothing()

    return this.find(log.id)
  }

  /** The user's log with this id, or null. */
  async find(id: string): Promise<WaterLog | null> {
    const [row] = await this.db
      .select(logColumns)
      .from(waterLogs)
      .where(this.owned(id))

    return row ?? null
  }

  /** Returns false when the user no longer has the log, or when deleting it would take its date's total below 0. */
  async delete(log: WaterLog): Promise<boolean> {
    const day = this.dayTotal(log.date)
    const result = await this.db
      .delete(waterLogs)
      .where(
        and(
          this.owned(log.id),
          exists(
            this.db
              .select()
              .from(day)
              .where(allowsChange(day.totalMl, -log.amountMl)),
          ),
        ),
      )

    return result.meta.changes > 0
  }

  /** The logs of one local date, oldest first. */
  async listByDate(date: string): Promise<WaterLog[]> {
    return this.db
      .select(logColumns)
      .from(waterLogs)
      .where(and(eq(waterLogs.userId, this.userId), eq(waterLogs.date, date)))
      .orderBy(asc(waterLogs.loggedAt), asc(waterLogs.id))
  }

  /** Every log of the user, oldest first. */
  async list(): Promise<WaterLog[]> {
    return this.db
      .select(logColumns)
      .from(waterLogs)
      .where(eq(waterLogs.userId, this.userId))
      .orderBy(asc(waterLogs.date), asc(waterLogs.loggedAt), asc(waterLogs.id))
  }

  /** Each date's sum within the inclusive range, oldest first; a date with no log is absent. */
  async totalsPerDate({
    from,
    to,
  }: { from?: string; to?: string } = {}): Promise<
    { date: string; totalMl: number }[]
  > {
    return this.db
      .select({
        date: waterLogs.date,
        totalMl: sql<number>`sum(${waterLogs.amountMl})`.mapWith(Number),
      })
      .from(waterLogs)
      .where(
        and(
          eq(waterLogs.userId, this.userId),
          from === undefined ? undefined : gte(waterLogs.date, from),
          to === undefined ? undefined : lte(waterLogs.date, to),
        ),
      )
      .groupBy(waterLogs.date)
      .orderBy(asc(waterLogs.date))
  }

  /** One local date's total and the time of its latest log, null with none. */
  async summaryByDate(
    date: string,
  ): Promise<{ totalMl: number; lastLoggedAt: string | null }> {
    const [row] = await this.db
      .select({
        lastLoggedAt: sql<string | null>`max(${waterLogs.loggedAt})`,
        totalMl: sql<number>`coalesce(sum(${waterLogs.amountMl}), 0)`,
      })
      .from(waterLogs)
      .where(and(eq(waterLogs.userId, this.userId), eq(waterLogs.date, date)))

    return { lastLoggedAt: row!.lastLoggedAt, totalMl: Number(row!.totalMl) }
  }

  /** One row with the date's total, to check inside a write: two requests that read the total before writing would both pass. */
  private dayTotal(date: string) {
    return this.db
      .select({
        totalMl: sql<number>`coalesce(sum(${waterLogs.amountMl}), 0)`.as(
          "total_ml",
        ),
      })
      .from(waterLogs)
      .where(and(eq(waterLogs.userId, this.userId), eq(waterLogs.date, date)))
      .as("day")
  }

  private owned(id: string) {
    return and(eq(waterLogs.id, id), eq(waterLogs.userId, this.userId))
  }
}

/** Adding water is always allowed; taking it away may not leave the total below 0. Always a condition, since without a WHERE SQLite reads the insert's ON CONFLICT as a join. */
function allowsChange(totalMl: SQL.Aliased<number>, changeMl: number) {
  return changeMl > 0 ? sql`true` : gte(totalMl, -changeMl)
}
