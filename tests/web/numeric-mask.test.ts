import { describe, expect, it } from "vitest"

import {
  appendDigit,
  deleteDigit,
  digitsFromFieldValue,
  digitsFromPastedText,
  editMaskedSelection,
  formatMaskedDigits,
  maskedDigitsToNumber,
  numberToMaskedDigits,
} from "../../apps/web/src/lib/numeric-mask"

function type(text: string, maxDigits = 4, start = ""): string {
  return [...text].reduce(
    (digits, character) => appendDigit(digits, character, maxDigits, false),
    start,
  )
}

describe("numeric mask", () => {
  it("fills digits from the right with a fixed decimal", () => {
    expect(formatMaskedDigits(type("724"), 1, ",")).toBe("72,4")
    expect(formatMaskedDigits(type("7"), 1, ",")).toBe("0,7")
    expect(formatMaskedDigits("", 1, ",")).toBe("")
    expect(formatMaskedDigits(type("1700"), 0, ",")).toBe("1700")
  })

  it("shows the language's decimal separator", () => {
    expect(formatMaskedDigits(type("724"), 1, ".")).toBe("72.4")
  })

  it("drops leading zeros but keeps a lone zero", () => {
    expect(type("0072")).toBe("72")
    expect(type("0")).toBe("0")
    expect(formatMaskedDigits(type("0"), 1, ",")).toBe("0,0")
  })

  it("caps the digit count", () => {
    expect(type("72456", 4)).toBe("7245")
    expect(type("2405", 3)).toBe("240")
  })

  it("ignores non-digit characters", () => {
    expect(type("7a,2")).toBe("72")
  })

  it("replaces the value when a digit is typed over a selection", () => {
    expect(appendDigit("7245", "8", 4, true)).toBe("8")
    expect(appendDigit("724", "a", 4, true)).toBe("724")
  })

  it("deletes the last digit, or clears over a selection", () => {
    expect(deleteDigit("724", false)).toBe("72")
    expect(deleteDigit("7", false)).toBe("")
    expect(deleteDigit("", false)).toBe("")
    expect(deleteDigit("724", true)).toBe("")
  })

  it("fills from pasted text with a dot or a comma", () => {
    expect(digitsFromPastedText("72.4", 1, 4)).toBe("724")
    expect(digitsFromPastedText("72,4", 1, 4)).toBe("724")
    expect(digitsFromPastedText(" 72 ", 1, 4)).toBe("720")
    expect(digitsFromPastedText("1700", 0, 4)).toBe("1700")
    expect(digitsFromPastedText("72,46", 1, 4)).toBe("725")
  })

  it("rejects pasted text that is not a number or does not fit", () => {
    expect(digitsFromPastedText("abc", 1, 4)).toBeNull()
    expect(digitsFromPastedText("-72,4", 1, 4)).toBeNull()
    expect(digitsFromPastedText("7245,0", 1, 4)).toBeNull()
  })

  it("takes the digits of a browser-applied value, keeping the old digits past the cap", () => {
    expect(digitsFromFieldValue("72,4", "", 4)).toBe("724")
    expect(digitsFromFieldValue("0072", "", 4)).toBe("72")
    expect(digitsFromFieldValue("123456", "1234", 4)).toBe("1234")
    expect(digitsFromFieldValue("", "724", 4)).toBe("")
  })

  it("converts between digits and numbers", () => {
    expect(maskedDigitsToNumber("724", 1)).toBe(72.4)
    expect(maskedDigitsToNumber("1700", 0)).toBe(1700)
    expect(maskedDigitsToNumber("", 1)).toBeNull()
    expect(numberToMaskedDigits(72.4, 1)).toBe("724")
    expect(numberToMaskedDigits(0, 1)).toBe("0")
    expect(numberToMaskedDigits(null, 1)).toBe("")
  })
})

/** The value after an edit, with "|" at the caret or around the selection; null when ignored. */
function edit(
  marked: string,
  change: string,
  { decimals = 1, decimalSeparator = ".", maxDigits = 4 } = {},
): string | null {
  const start = marked.indexOf("|")
  const last = marked.lastIndexOf("|")
  const end = last === start ? start : last - 1
  const value = marked.replaceAll("|", "")
  const digits = digitsFromFieldValue(value, "", 9)
  const result = editMaskedSelection(digits, { end, start }, change, {
    decimalSeparator,
    decimals,
    maxDigits,
  })

  if (!result) {
    return null
  }

  const next = formatMaskedDigits(result.digits, decimals, decimalSeparator)

  return `${next.slice(0, result.caret)}|${next.slice(result.caret)}`
}

describe("editing at the caret", () => {
  it.each([".", ","])("inserts at each position with %s", (separator) => {
    const at = (marked: string) =>
      edit(marked.replace(".", separator), "5", {
        decimalSeparator: separator,
      })?.replace(separator, ".")

    expect(at("|72.4")).toBe("5|72.4")
    expect(at("7|2.4")).toBe("75|2.4")
    expect(at("72|.4")).toBe("725|.4")
    expect(at("72.|4")).toBe("725|.4")
    expect(at("72.4|")).toBe("724.5|")
  })

  it("inserts at each position without decimals", () => {
    const whole = { decimals: 0 }

    expect(edit("|170", "5", whole)).toBe("5|170")
    expect(edit("1|70", "5", whole)).toBe("15|70")
    expect(edit("170|", "5", whole)).toBe("1705|")
  })

  it("replaces only the selection", () => {
    expect(edit("72.|4|", "9")).toBe("72.9|")
    expect(edit("|7|2.4", "9")).toBe("9|2.4")
    expect(edit("7|2.|4", "9")).toBe("79|.4")
    expect(edit("|72.4|", "9")).toBe("0.9|")
    expect(edit("1|7|0", "9", { decimals: 0 })).toBe("19|0")
  })

  it("deletes before the caret, skipping the separator", () => {
    expect(edit("|72.4", "backward")).toBeNull()
    expect(edit("7|2.4", "backward")).toBe("|2.4")
    expect(edit("72|.4", "backward")).toBe("7|.4")
    expect(edit("72.|4", "backward")).toBe("7|.4")
    expect(edit("72.4|", "backward")).toBe("7.2|")
    expect(edit("1|70", "backward", { decimals: 0 })).toBe("|70")
  })

  it("deletes after the caret, skipping the separator", () => {
    expect(edit("|72,4", "forward", { decimalSeparator: "," })).toBe("|2,4")
    expect(edit("7|2.4", "forward")).toBe("7|.4")
    expect(edit("72|.4", "forward")).toBe("7.2|")
    expect(edit("72.|4", "forward")).toBe("7.2|")
    expect(edit("72.4|", "forward")).toBeNull()
    expect(edit("17|0", "forward", { decimals: 0 })).toBe("17|")
  })

  it("deletes a selection from either side", () => {
    expect(edit("7|2.|4", "backward")).toBe("7|.4")
    expect(edit("7|2.|4", "forward")).toBe("7|.4")
    expect(edit("|72.4|", "backward")).toBe("|")
  })

  it("empties the field with its last digit, past the padding zeros", () => {
    expect(edit("0.7|", "backward")).toBe("|")
    expect(edit("0.05|", "backward", { decimals: 2 })).toBe("|")
    expect(edit("1|00", "backward", { decimals: 0 })).toBe("|0")
  })

  it("steps over a padding zero that can't be deleted", () => {
    expect(edit("0.0|5", "backward", { decimals: 2 })).toBe("0|.05")
  })

  it("ignores a digit past the cap and anything but a digit", () => {
    expect(edit("7|24.5", "1")).toBeNull()
    expect(edit("7|2.4", ".")).toBeNull()
    expect(edit("7|2.4", "12")).toBeNull()
  })

  it("types into an empty field", () => {
    expect(edit("|", "7")).toBe("0.7|")
    expect(edit("0.7|", "2")).toBe("7.2|")
  })
})
