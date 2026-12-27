import { describe, expect, it } from "vitest"

// @ts-expect-error The script is plain JavaScript.
import * as script from "../../infra/scripts/check-user-filters.mjs"

const { findProblems, findUserFilters } = script as {
  findProblems: (
    filters: { key: string; name: string; caught: boolean }[],
    redundant: Record<string, string>,
  ) => string[]
  findUserFilters: (source: string) => {
    start: number
    end: number
    line: number
    method: string
    without: string
  }[]
}

const rawFilter = "$" + "{goals.userId} = $" + "{this.userId}"

describe("findUserFilters", () => {
  it("finds a filter with its line and method, on one line or several", () => {
    const source = `class Repository {
  async list() {
    return this.db.where(eq(goals.userId, this.userId))
  }

  private owned(id: string) {
    return and(
      eq(goals.id, id),
      eq(
        goals.userId,
        this.userId,
      ),
    )
  }
}`

    expect(
      findUserFilters(source).map(({ line, method, without }) => ({
        line,
        method,
        without,
      })),
    ).toEqual([
      { line: 3, method: "list", without: "undefined" },
      { line: 9, method: "owned", without: "undefined" },
    ])
  })

  it("covers the user's own row, joins and raw SQL, and leaves other comparisons", () => {
    const source = `eq(users.id, id) eq(users.id, sessions.userId) ${rawFilter} eq(goals.id, id)`

    expect(
      findUserFilters(source).map(({ start, end }) => source.slice(start, end)),
    ).toEqual(["eq(users.id, id)", "eq(users.id, sessions.userId)", rawFilter])
  })
})

describe("findProblems", () => {
  const filter = (key: string, caught: boolean) => ({
    key,
    name: key,
    caught,
  })

  it("accepts filters a test covers and redundant ones", () => {
    expect(
      findProblems([filter("a.ts list", true), filter("a.ts get", false)], {
        "a.ts get": "reason",
      }),
    ).toEqual([])
  })

  it("reports a filter no test covers", () => {
    expect(findProblems([filter("a.ts list", false)], {})).toEqual([
      expect.stringContaining("a.ts list"),
    ])
  })

  it("reports a redundant entry that a test covers or that is gone", () => {
    expect(
      findProblems([filter("a.ts get", true)], {
        "a.ts get": "reason",
        "a.ts removed": "reason",
      }),
    ).toHaveLength(2)
  })
})
