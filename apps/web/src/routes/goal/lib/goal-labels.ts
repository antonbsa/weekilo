import type { Language } from "@contracts/auth"
import type { Translate } from "@domain/messages"
import { formatDayMonth } from "@/lib/date-format"

/** A start weight's label: it is today's ("Current") or the chosen day's ("On DD/MM"). */
export function startReferenceLabel(
  language: Language,
  startDate: string,
  today: string,
  t: Translate,
): string {
  return startDate === today || startDate === ""
    ? t("goal.preview.current")
    : t("goal.preview.on", { date: formatDayMonth(language, startDate) })
}
