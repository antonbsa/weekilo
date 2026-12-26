import { describe, expect, it } from "vitest"

// @ts-expect-error The script is plain JavaScript.
import { validate } from "../../infra/scripts/docs-indexes.mjs"

const check = validate as (records: object[]) => string[]

function adr(name: string, relations: Record<string, string[]> = {}) {
  return {
    file: `docs/decisions/${name}.md`,
    id: name.slice(0, 4),
    meta: { area: "web", status: "Accepted", ...relations },
    problems: [],
    prose: "Accepted.",
    title: name,
  }
}

describe("validate", () => {
  it("accepts ADRs with their own numbers and both sides of a relation", () => {
    expect(
      check([
        adr("0001-first", { "amended-by": ["0002"] }),
        adr("0002-second", { amends: ["0001"] }),
      ]),
    ).toEqual([])
  })

  it("reports a relation recorded on one side only", () => {
    expect(
      check([
        adr("0001-first", { "amended-by": ["0002"] }),
        adr("0002-second"),
      ]),
    ).toEqual([
      "docs/decisions/0001-first.md: amended-by 0002: docs/decisions/0002-second.md lacks the inverse (amends)",
    ])
  })

  it("reports a number used twice, without the relation errors it causes", () => {
    expect(
      check([
        adr("0001-first", { "amended-by": ["0002"] }),
        adr("0002-amends-first", { amends: ["0001"] }),
        adr("0002-unrelated"),
      ]),
    ).toEqual([
      "docs/decisions/0002-unrelated.md: number 0002 is already used by docs/decisions/0002-amends-first.md, renumber one of them",
    ])
  })
})
