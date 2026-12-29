import { describe, expect, it } from "vitest"

import { parseMlDigits } from "../../apps/web/src/lib/water-amount"

describe("parseMlDigits", () => {
  it("reads a whole amount, limits included", () => {
    for (const [digits, ml] of [
      ["10", 10],
      ["250", 250],
      ["3000", 3000],
    ] as const) {
      expect(parseMlDigits(digits, 10, 3000), digits).toBe(ml)
    }
  })

  it("refuses an empty amount or one outside the limits", () => {
    for (const digits of ["", "0", "9", "3001"]) {
      expect(parseMlDigits(digits, 10, 3000), digits).toBeNull()
    }
  })
})
