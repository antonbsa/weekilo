import type { Language } from "@contracts/auth"
import type { Goal } from "@contracts/goals"
import { daysBetween } from "@domain/date"
import { effectiveDeadline } from "@domain/goal"
import type { Translate } from "@domain/messages"
import { formatDayMonth, formatDisplayDateFromIso } from "@/lib/date-format"
import { numericField } from "@/lib/numeric-field"
import type { Units } from "@/lib/units"
import type { PastGoal } from "@/routes/goal/lib/goal-result"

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

/** A line of what the goal is: a name and its value. */
export type GoalFact = { label: string; value: string }

/** Maintain's tolerance, or the pace and the deadline, set or implied by it. */
export function goalPaceFacts(
  language: Language,
  goal: Goal,
  t: Translate,
  units: Units,
): GoalFact[] {
  const amount = (key: "toleranceKg" | "weeklyRateKg", kg: number) =>
    `${numericField(key, units).format(kg, language)} ${units.weight}`

  if (goal.type === "maintain") {
    return goal.toleranceKg === null
      ? []
      : [
          {
            label: t("goal.tolerance.label"),
            value: `± ${amount("toleranceKg", goal.toleranceKg)}`,
          },
        ]
  }

  const deadline = effectiveDeadline(goal)

  if (deadline === null) {
    return [{ label: t("goal.pace.label"), value: t("goal.pace.none") }]
  }

  return [
    ...(goal.weeklyRateKg === null
      ? []
      : [
          {
            label: t("goal.rate.label"),
            value: amount("weeklyRateKg", goal.weeklyRateKg),
          },
        ]),
    {
      label: t("goal.pace.deadline"),
      value: formatDisplayDateFromIso(language, deadline),
    },
  ]
}

/** The first and last days of a past goal. */
export function goalPeriod(
  language: Language,
  { endDate, startDate }: PastGoal,
  t: Translate,
): string {
  return t("goal.period", {
    from: formatDisplayDateFromIso(language, startDate),
    to: formatDisplayDateFromIso(language, endDate),
  })
}

/** How long a past goal was in force, both ends included. */
export function goalDuration(
  { endDate, startDate }: PastGoal,
  t: Translate,
): string {
  return t("goal.duration", { count: daysBetween(startDate, endDate) + 1 })
}
