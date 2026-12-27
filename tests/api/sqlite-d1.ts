import { readdirSync, readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { setTimeout as wait } from "node:timers/promises"

const migrationsDir = new URL("../../infra/migrations/", import.meta.url)

type SqlValue = string | number | null

/** https://developers.cloudflare.com/d1/platform/limits/ */
const D1_MAX_BOUND_PARAMETERS = 100

/** A timer, since a `setImmediate` is too short for two requests to overlap reliably. */
const roundTrip = () => wait(1)

/**
 * A D1 stand-in backed by real SQLite and the real migrations, so SQL is parsed and executed instead of matched by text.
 * Each call takes a round trip before it runs, so concurrent requests interleave as in production.
 */
export function createSqliteD1(): { d1: D1Database; sqlite: DatabaseSync } {
  const sqlite = new DatabaseSync(":memory:", {
    limits: { variableNumber: D1_MAX_BOUND_PARAMETERS },
  })

  for (const name of readdirSync(migrationsDir)
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    sqlite.exec(readFileSync(new URL(name, migrationsDir), "utf8"))
  }

  class Statement {
    private bindings: SqlValue[] = []
    private readonly sql: string

    constructor(sql: string) {
      this.sql = sql
    }

    bind(...values: SqlValue[]) {
      this.bindings = values

      return this
    }

    /** D1 returns `results` from `run()` too, so every statement runs through one path. */
    private execute(returnArrays: boolean) {
      const statement = sqlite.prepare(this.sql)

      statement.setReturnArrays(returnArrays)

      const columns = statement.columns().map((column) => column.name)

      if (columns.length === 0) {
        const result = statement.run(...this.bindings)

        return { columns, meta: { changes: Number(result.changes) }, rows: [] }
      }

      const rows = statement.all(...this.bindings)
      const changes = /^\s*(select|with|pragma)\b/i.test(this.sql)
        ? 0
        : Number(
            (
              sqlite.prepare("SELECT changes() AS changes").get() as {
                changes: number
              }
            ).changes,
          )

      return { columns, meta: { changes }, rows }
    }

    /** The batch runs this one directly: a round trip inside its transaction would let other calls in. */
    runNow() {
      const { meta, rows } = this.execute(false)

      return { results: rows, success: true, meta }
    }

    async run() {
      await roundTrip()

      return this.runNow()
    }

    async all() {
      return this.run()
    }

    async raw(options?: { columnNames?: boolean }) {
      await roundTrip()

      const { columns, rows } = this.execute(true)

      return options?.columnNames ? [columns, ...rows] : rows
    }

    async first() {
      await roundTrip()

      return sqlite.prepare(this.sql).get(...this.bindings) ?? null
    }
  }

  const d1 = {
    prepare: (sql: string) => new Statement(sql),
    async batch(statements: Statement[]) {
      await roundTrip()
      sqlite.exec("BEGIN")

      try {
        const results = statements.map((statement) => statement.runNow())

        sqlite.exec("COMMIT")

        return results
      } catch (error) {
        sqlite.exec("ROLLBACK")
        throw error
      }
    },
  } as unknown as D1Database

  return { d1, sqlite }
}
