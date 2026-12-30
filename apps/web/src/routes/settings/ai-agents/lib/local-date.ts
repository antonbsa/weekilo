import type { Language } from "@contracts/auth"
import { formatDisplayDateFromIso, toIsoDate } from "@/lib/date-format"

/** The device's calendar day of a timestamp, as shown to the user. */
export function formatLocalDate(language: Language, timestamp: string): string {
  return formatDisplayDateFromIso(language, toIsoDate(new Date(timestamp)))
}
