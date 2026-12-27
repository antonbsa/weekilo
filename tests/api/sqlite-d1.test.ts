import { describe, expect, it } from "vitest"

import { createSqliteD1 } from "./sqlite-d1"

function setup() {
  const { d1, sqlite } = createSqliteD1()

  sqlite.exec(
    `INSERT INTO users (id, display_name, created_at, updated_at) VALUES ('a', 'A', 't', 't'), ('b', 'B', 't', 't')`,
  )

  return d1
}

describe("sqlite D1 fake", () => {
  it("raw() returns rows as value arrays in column order", async () => {
    const rows = await setup()
      .prepare("SELECT id, display_name FROM users WHERE id = ?")
      .bind("a")
      .raw()

    expect(rows).toEqual([["a", "A"]])
  })

  it("raw({ columnNames: true }) puts the column names first, even without rows", async () => {
    const d1 = setup()

    expect(
      await d1
        .prepare("SELECT id, display_name FROM users ORDER BY id")
        .raw({ columnNames: true }),
    ).toEqual([
      ["id", "display_name"],
      ["a", "A"],
      ["b", "B"],
    ])
    expect(
      await d1
        .prepare("SELECT id FROM users WHERE id = 'x'")
        .raw({ columnNames: true }),
    ).toEqual([["id"]])
  })

  it("all() returns results, success and meta", async () => {
    const result = await setup()
      .prepare("SELECT id FROM users ORDER BY id")
      .all()

    expect(result).toMatchObject({
      results: [{ id: "a" }, { id: "b" }],
      success: true,
    })
    expect(result.meta.changes).toBe(0)
  })

  it("run() reports changes and returns RETURNING rows as results", async () => {
    const d1 = setup()

    const update = await d1
      .prepare("UPDATE users SET display_name = ? WHERE id = ?")
      .bind("Z", "a")
      .run()

    expect(update).toMatchObject({ results: [], success: true })
    expect(update.meta.changes).toBe(1)

    const deleted = await d1
      .prepare("DELETE FROM users WHERE id = ? RETURNING id")
      .bind("b")
      .run()

    expect(deleted.results).toEqual([{ id: "b" }])
    expect(deleted.meta.changes).toBe(1)
  })

  it("first() returns the first row or null", async () => {
    const d1 = setup()

    expect(
      await d1.prepare("SELECT id FROM users WHERE id = ?").bind("a").first(),
    ).toEqual({ id: "a" })
    expect(
      await d1.prepare("SELECT id FROM users WHERE id = ?").bind("x").first(),
    ).toBeNull()
  })

  it("batch() returns each statement's rows and meta", async () => {
    const d1 = setup()

    const results = await d1.batch([
      d1.prepare("UPDATE users SET display_name = 'Q' WHERE id = 'a'"),
      d1.prepare("SELECT display_name FROM users WHERE id = 'a'"),
    ])

    expect(results[0].meta.changes).toBe(1)
    expect(results[1].results).toEqual([{ display_name: "Q" }])
  })

  it("batch() rolls back every statement when one fails", async () => {
    const d1 = setup()

    await expect(
      d1.batch([
        d1.prepare("UPDATE users SET display_name = 'Q' WHERE id = 'a'"),
        d1.prepare(
          "INSERT INTO users (id, display_name, created_at, updated_at) VALUES ('a', 'dup', 't', 't')",
        ),
      ]),
    ).rejects.toThrow()

    expect(
      await d1.prepare("SELECT display_name FROM users WHERE id = 'a'").first(),
    ).toEqual({ display_name: "A" })
  })

  it("refuses more than the 100 bound parameters D1 allows", async () => {
    const d1 = setup()
    const selectIn = (count: number) =>
      d1
        .prepare(
          `SELECT id FROM users WHERE id IN (${Array(count).fill("?").join(", ")})`,
        )
        .bind(...Array(count).fill("a"))
        .all()

    expect((await selectIn(100)).results).toEqual([{ id: "a" }])
    await expect(selectIn(101)).rejects.toThrow("too many SQL variables")
  })

  it("lets concurrent callers interleave between two calls", async () => {
    const d1 = setup()
    const steps: string[] = []
    const readThenWrite = async (caller: string) => {
      await d1.prepare("SELECT id FROM users").all()
      steps.push(`${caller} read`)
      await d1.prepare("UPDATE users SET display_name = 'Q'").run()
      steps.push(`${caller} wrote`)
    }

    await Promise.all([readThenWrite("1"), readThenWrite("2")])

    expect(steps).toEqual(["1 read", "2 read", "1 wrote", "2 wrote"])
  })

  it("batch() lets no other call in between its statements", async () => {
    const d1 = setup()
    const rename = (name: string) =>
      d1.prepare("UPDATE users SET display_name = ? WHERE id = 'a'").bind(name)
    const failing = d1.batch([
      rename("batch"),
      d1.prepare("SELECT abs('x', 1)"),
    ])
    const other = rename("other").run()

    await expect(failing).rejects.toThrow()
    await other

    expect(
      await d1.prepare("SELECT display_name FROM users WHERE id = 'a'").first(),
    ).toEqual({ display_name: "other" })
  })
})
