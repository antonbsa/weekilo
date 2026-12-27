/**
 * Right-to-left digit mask: the field state is only the digits ("724") and the
 * decimal separator is inserted on display ("72,4" or "72.4").
 */

const LEADING_ZEROS = /^0+(?=\d)/

/** Formats the stored digits for display, for example `"724"` with 1 decimal to `"72,4"` for the separator `","`. */
export function formatMaskedDigits(
  digits: string,
  decimals: number,
  decimalSeparator: string,
): string {
  if (digits === "") {
    return ""
  }

  if (decimals === 0) {
    return digits
  }

  const padded = digits.padStart(decimals + 1, "0")

  return `${padded.slice(0, -decimals)}${decimalSeparator}${padded.slice(-decimals)}`
}

export function maskedDigitsToNumber(
  digits: string,
  decimals: number,
): number | null {
  return digits === "" ? null : Number(digits) / 10 ** decimals
}

export function numberToMaskedDigits(
  value: number | null,
  decimals: number,
): string {
  return value === null ? "" : String(Math.round(value * 10 ** decimals))
}

/** On a touch screen a typed digit appends wherever the caret is, or replaces the value over a selection; other characters and digits past the cap are ignored. */
export function appendDigit(
  digits: string,
  character: string,
  maxDigits: number,
  hasSelection: boolean,
): string {
  if (!/^\d$/.test(character)) {
    return digits
  }

  const next = `${hasSelection ? "" : digits}${character}`.replace(
    LEADING_ZEROS,
    "",
  )

  return next.length > maxDigits ? digits : next
}

/** On a touch screen delete removes the last digit; over a selection it clears the field. */
export function deleteDigit(digits: string, hasSelection: boolean): string {
  return hasSelection ? "" : digits.slice(0, -1)
}

/**
 * Edits at a selection of the formatted value, returning the new digits and where the caret goes.
 * Null when nothing is to change: not a digit, past the cap, or nothing on that side to delete.
 */
export function editMaskedSelection(
  digits: string,
  selection: { end: number; start: number },
  /** A typed digit, or the side of the caret to delete. */
  change: string,
  {
    decimalSeparator,
    decimals,
    maxDigits,
  }: { decimalSeparator: string; decimals: number; maxDigits: number },
): { caret: number; digits: string } | null {
  const isDelete = change === "backward" || change === "forward"

  if (!isDelete && !/^\d$/.test(change)) {
    return null
  }

  const value = formatMaskedDigits(digits, decimals, decimalSeparator)
  const separatorAt = decimals > 0 ? value.indexOf(decimalSeparator) : -1
  const toShownIndex = (position: number) =>
    separatorAt >= 0 && position > separatorAt ? position - 1 : position
  // The digits on screen, including the zeros that pad a small value ("07" for "0.7").
  const shown = value.replace(decimalSeparator, "")
  let start = toShownIndex(selection.start)
  let end = toShownIndex(selection.end)

  if (isDelete && start === end) {
    if (change === "backward") {
      start = Math.max(0, start - 1)
    } else {
      end = Math.min(shown.length, end + 1)
    }

    if (start === end) {
      return null
    }
  }

  const edited = `${shown.slice(0, start)}${isDelete ? "" : change}${shown.slice(end)}`
  const deletesEveryDigit =
    isDelete && start <= shown.length - digits.length && end === shown.length
  const next = deletesEveryDigit ? "" : edited.replace(LEADING_ZEROS, "")

  if (next.length > maxDigits) {
    return null
  }

  // Counted from the right, which padding and dropped leading zeros don't shift.
  let after = shown.length - end

  // A deleted padding zero comes back, so the caret steps over it.
  if (isDelete && next === digits && change === "backward") {
    after = shown.length - start
  }

  const nextValue = formatMaskedDigits(next, decimals, decimalSeparator)
  const skipsSeparator = decimals > 0 && after >= decimals

  return {
    caret: Math.max(0, nextValue.length - after - (skipsSeparator ? 1 : 0)),
    digits: next,
  }
}

/**
 * Digits for a pasted number such as `72,4` or `72.4`. Returns null when the
 * text is not a plain number or does not fit the cap, so the paste is ignored.
 */
export function digitsFromPastedText(
  text: string,
  decimals: number,
  maxDigits: number,
): string | null {
  const normalized = text.replace(/\s/g, "")

  if (!/^\d+([.,]\d+)?$/.test(normalized)) {
    return null
  }

  const digits = String(
    Math.round(parseFloat(normalized.replace(",", ".")) * 10 ** decimals),
  )

  return digits.length > maxDigits ? null : digits
}

/** Fallback for edits the browser applies itself (autofill, voice input): keep the digits of the new value. */
export function digitsFromFieldValue(
  value: string,
  previousDigits: string,
  maxDigits: number,
): string {
  const digits = value.replace(/\D/g, "").replace(LEADING_ZEROS, "")

  return digits.length > maxDigits ? previousDigits : digits
}
