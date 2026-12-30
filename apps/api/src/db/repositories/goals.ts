import { and, eq, gte, isNotNull, isNull, lte, max, or, sql } from "drizzle-orm"

import type { Goal } from "@contracts/goals"
import { columnsWithout, createDb, type Db } from "../client"
import { goals } from "../schema"

/** A goal version to store: everything but the id and the end date, which the repository sets. */
export type NewGoal = Omit<Goal, "endDate" | "id">

type GoalRepositoryOptions = {
  createId?: () => string
  now?: () => Date
}

const goalColumns = columnsWithout(goals, "userId", "createdAt", "updatedAt")

/** One user's goal versions; every statement is scoped to that user. */
export class GoalRepository {
  private readonly createId: () => string
  private readonly db: Db
  private readonly now: () => Date

  constructor(
    d1: D1Database,
    private readonly userId: string,
    options: GoalRepositoryOptions = {},
  ) {
    this.db = createDb(d1)
    this.createId = options.createId ?? (() => crypto.randomUUID())
    this.now = options.now ?? (() => new Date())
  }

  async getActive(): Promise<Goal | null> {
    const [row] = await this.db
      .select(goalColumns)
      .from(goals)
      .where(and(eq(goals.userId, this.userId), isNull(goals.endDate)))

    return row ? mapGoalRow(row) : null
  }

  /** End date of the latest closed goal, null when there is none. */
  async latestEndDate(): Promise<string | null> {
    const [row] = await this.db
      .select({ endDate: max(goals.endDate) })
      .from(goals)
      .where(eq(goals.userId, this.userId))

    return row?.endDate ?? null
  }

  /** Goals whose validity overlaps the inclusive range, oldest first; either bound can be omitted. */
  async list(range: { from?: string; to?: string } = {}): Promise<Goal[]> {
    const rows = await this.db
      .select(goalColumns)
      .from(goals)
      .where(
        and(
          eq(goals.userId, this.userId),
          range.to ? lte(goals.startDate, range.to) : undefined,
          range.from
            ? or(isNull(goals.endDate), gte(goals.endDate, range.from))
            : undefined,
        ),
      )
      .orderBy(goals.startDate, sql`rowid`)

    return rows.map(mapGoalRow)
  }

  /** Opens the user's goal, or replaces the one a concurrent save opened first. */
  async insert(goal: NewGoal): Promise<Goal> {
    const [row] = await this.openGoal(goal)

    return mapGoalRow(row!)
  }

  /** Replaces the targets, start date and start references of the active goal, keeping its id. */
  async overwrite(id: string, goal: NewGoal): Promise<Goal> {
    await this.db
      .update(goals)
      .set({ ...goal, updatedAt: this.now().toISOString() })
      .where(and(eq(goals.id, id), eq(goals.userId, this.userId)))

    return { ...goal, endDate: null, id }
  }

  /** Ends the goal `id` and opens the new one in one batch, so there is never a moment with two active goals or none. */
  async closeAndInsert(
    id: string,
    endDate: string,
    goal: NewGoal,
  ): Promise<Goal> {
    const [, [row]] = await this.db.batch([
      this.endGoal(id, endDate),
      this.openGoal(goal),
    ])

    return mapGoalRow(row!)
  }

  /** Returns false when the user has no goal with this id. */
  async end(id: string, endDate: string): Promise<boolean> {
    const result = await this.endGoal(id, endDate)

    return result.meta.changes > 0
  }

  /** Returns false when the user has no goal with this id. */
  async delete(id: string): Promise<boolean> {
    const result = await this.db
      .delete(goals)
      .where(and(eq(goals.id, id), eq(goals.userId, this.userId)))

    return result.meta.changes > 0
  }

  /** Returns false when the user has no goal with this id that ended. */
  async deletePast(id: string): Promise<boolean> {
    const result = await this.db
      .delete(goals)
      .where(
        and(
          eq(goals.id, id),
          eq(goals.userId, this.userId),
          isNotNull(goals.endDate),
        ),
      )

    return result.meta.changes > 0
  }

  private endGoal(id: string, endDate: string) {
    return this.db
      .update(goals)
      .set({ endDate, updatedAt: this.now().toISOString() })
      .where(and(eq(goals.id, id), eq(goals.userId, this.userId)))
  }

  /** An upsert, since a save sent twice at once finds no active goal both times and a user can have only one. */
  private openGoal(goal: NewGoal) {
    const timestamp = this.now().toISOString()

    return this.db
      .insert(goals)
      .values({
        ...goal,
        endDate: null,
        id: this.createId(),
        userId: this.userId,
        createdAt: timestamp,
        updatedAt: timestamp,
      })
      .onConflictDoUpdate({
        target: goals.userId,
        targetWhere: isNull(goals.endDate),
        set: { ...goal, updatedAt: timestamp },
      })
      .returning(goalColumns)
  }
}

/** The column is plain text; the repository only ever stores a valid type. */
function mapGoalRow(
  row: Omit<typeof goals.$inferSelect, "userId" | "createdAt" | "updatedAt">,
): Goal {
  return { ...row, type: row.type as Goal["type"] }
}
