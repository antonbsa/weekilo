import type { Language } from "@contracts/auth"
import type { Goal, GoalMetric, GoalStatusKind } from "@contracts/goals"
import { startOf, type GoalRecord } from "@domain/goal"
import { goalProgress, type GoalMetricProgress } from "@domain/goal-progress"
import type { Translate } from "@domain/messages"
import { METRIC_CATALOG, withAccountUnits } from "@/lib/metric-catalog"
import { formatOneDecimal } from "@/lib/number-format"
import { OVERVIEW_CATALOG_KEYS, OVERVIEW_MISSING } from "@/lib/overview"
import { toDisplayValue, type Units } from "@/lib/units"

/** A goal that ended; `endDate` is the last day it was in force. */
export type PastGoal = Goal & { endDate: string }

export type GoalMetricResult = {
  /** The 7-day average on the goal's last day, null without a value in it. */
  final: number | null
  kind: "in_band" | "no_data" | "out_of_band" | "reached" | "remaining"
  metric: GoalMetric
  /** The distance to the target, only for `remaining`. */
  remaining: number | null
  start: number | null
  target: number | null
}

export type GoalResult = {
  /** Body fat, muscle and waist in that order, only those with a target. */
  secondary: GoalMetricResult[]
  weight: GoalMetricResult
}

export function isPastGoal(goal: Goal): goal is PastGoal {
  return goal.endDate !== null
}

/** The deadline and the pace don't count here: a goal that ended either got there or stopped short. */
function resultKind({
  current,
  status,
}: GoalMetricProgress): GoalMetricResult["kind"] {
  if (current === null) {
    return "no_data"
  }

  return status === "reached" ||
    status === "in_band" ||
    status === "out_of_band"
    ? status
    : "remaining"
}

/** How a goal ended, by the averages on its last day. Computed on each read, so correcting an old record changes it. */
export function getGoalResult(
  goal: PastGoal,
  records: readonly GoalRecord[],
): GoalResult {
  const progress = goalProgress(records, goal, goal.endDate)
  const resultOf = (metric: GoalMetricProgress): GoalMetricResult => ({
    final: metric.current,
    kind: resultKind(metric),
    metric: metric.metric,
    remaining: metric.remaining,
    start: startOf(goal, metric.metric),
    target: metric.target,
  })

  return {
    secondary: progress.secondary.map(resultOf),
    weight: resultOf(progress.weight),
  }
}

/** The past goals, newest first. */
export function getPastGoals(goals: readonly Goal[]): PastGoal[] {
  return goals
    .filter(isPastGoal)
    .sort((a, b) => (a.startDate < b.startDate ? 1 : -1))
}

/** A metric's result as the screens show it, in the account's units. */
export type GoalResultRow = {
  final: string
  label: string
  metric: GoalMetric
  /** `kind` picks the icon; null without data at the end. */
  outcome: { kind: GoalStatusKind | null; label: string }
  start: string
  target: string
  unit: string
}

export function showGoalResult(
  language: Language,
  result: GoalMetricResult,
  t: Translate,
  units: Units,
): GoalResultRow {
  const key = OVERVIEW_CATALOG_KEYS[result.metric]
  const { changeUnit, label, unit } = withAccountUnits(
    key,
    METRIC_CATALOG[key],
    units,
  )
  const show = (value: number | null) =>
    value === null
      ? OVERVIEW_MISSING
      : formatOneDecimal(language, toDisplayValue(key, value, units))

  return {
    final: show(result.final),
    label: label(t),
    metric: result.metric,
    outcome:
      result.kind === "no_data"
        ? { kind: null, label: t("goal.past.noData") }
        : result.kind === "remaining"
          ? {
              kind: "distance_only",
              label: t("overview.remaining", {
                unit: changeUnit,
                value: show(result.remaining),
              }),
            }
          : { kind: result.kind, label: t(`overview.status.${result.kind}`) },
    start: show(result.start),
    target: show(result.target),
    unit,
  }
}
