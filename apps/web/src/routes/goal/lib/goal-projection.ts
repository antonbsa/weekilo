import type { Goal, GoalStatusKind, GoalType } from "@contracts/goals"
import type { TrendPoint } from "@contracts/trends"
import { addDays, daysBetween } from "@domain/date"
import {
  effectiveDeadline,
  goalMetricStatus,
  maintainRange,
  sevenDayAverage,
  validateGoalAgainstStart,
} from "@domain/goal"
import { isWithinMeasurementLimit } from "@domain/measurement"
import { getWeekRange } from "@domain/week-range"
import { getGoalLine, type GoalLineSegment } from "@/lib/goal-line"
import {
  getStoredPoints,
  getWeeklyAverages,
  getYAxis,
  type MetricPoint,
  type WeeklyAverage,
} from "@/lib/trend-metrics"
import { toDisplayValue, type Units } from "@/lib/units"
import { goalField } from "@/routes/goal/lib/goal-fields"
import type { GoalFormState } from "@/routes/goal/lib/goal-draft"

/** Days of history shown before a goal that has just started. */
const HISTORY_DAYS = 28
/** The least the chart runs past today when the goal has no date to end on. */
const OPEN_DAYS = 14

export const DRAFT_GOAL_ID = "draft"
export const BAND_TOP_ID = "band-top"
export const BAND_BOTTOM_ID = "band-bottom"
/** The mark the weekly line ends on, today's 7-day average. */
export const TODAY_KEY = "today"

/** What the chart follows in the form. */
export type GoalDraft = {
  /** The goal as saving now would define it, weight only; null while the target can't be drawn. */
  goal: Goal | null
  startDate: string
  startWeightKg: number | null
  type: GoalType
}

/** Reads the form while it is still being filled: a pace or tolerance that isn't usable yet counts as unset. */
export function getGoalDraft({
  saved,
  startWeightKg: loadedStartKg,
  state,
  units,
}: {
  /** The active goal, whose stored values a field left as shown keeps. */
  saved: Goal | null
  /** The start reference at the form's start date, null while it loads. */
  startWeightKg: number | null
  state: GoalFormState
  units: Units
}): GoalDraft {
  const { startDate, type } = state
  const startWeightKg =
    loadedStartKg ??
    (saved?.startDate === startDate ? saved.startWeightKg : null)
  const target = goalField("weightKg", units).stored(
    state.weightDigits,
    saved?.targetWeightKg,
  )
  const draft = { goal: null, startDate, startWeightKg, type }

  if (
    target === null ||
    startWeightKg === null ||
    // Half-typed: "72" reads as 7.2 until the last digit.
    !isWithinMeasurementLimit("weightKg", target)
  ) {
    return draft
  }

  const hasDeadline =
    state.paceChoice === "deadline" && state.deadline > startDate
  const goal: Goal = {
    deadline: hasDeadline ? state.deadline : null,
    endDate: null,
    id: DRAFT_GOAL_ID,
    startBodyFatPercentage: null,
    startDate,
    startMusclePercentage: null,
    startWaistCm: null,
    startWeightKg,
    targetBodyFatPercentage: null,
    targetMusclePercentage: null,
    targetWaistCm: null,
    targetWeightKg: target,
    toleranceKg:
      type === "maintain"
        ? goalField("toleranceKg", units).stored(
            state.toleranceDigits,
            saved?.toleranceKg,
          ) || null
        : null,
    type,
    weeklyRateKg:
      state.paceChoice === "rate"
        ? goalField("weeklyRateKg", units).stored(
            state.rateDigits,
            saved?.weeklyRateKg,
          ) || null
        : null,
  }
  const start = {
    bodyFatPercentage: null,
    musclePercentage: null,
    waistCm: null,
    weightKg: startWeightKg,
  }

  return validateGoalAgainstStart(goal, start).ok ? { ...draft, goal } : draft
}

/** The weight so far and the way to the target; values are in the account's units, except `Kg` ones. */
export type GoalProjection = {
  /** Null with nothing to draw. */
  axis: ReturnType<typeof getYAxis> | null
  deadline: string | null
  end: string
  /** The expected line, and the edges of Maintain's range. */
  goalLine: GoalLineSegment[]
  points: MetricPoint[]
  /** What is left to the target; null once reached and for Maintain. */
  remainingKg: number | null
  start: string
  /** Null before the goal has a day behind it, and without a weight in the last 7 days. */
  status: GoalStatusKind | null
  toleranceKg: number | null
  weeks: WeeklyAverage[]
}

export function getGoalProjection({
  currentWeightKg,
  draft,
  records,
  today,
  units,
}: {
  /** Today's start reference: the 7-day average, or the latest weight. */
  currentWeightKg: number | null
  draft: GoalDraft
  records: Array<TrendPoint & { pending?: true }>
  today: string
  units: Units
}): GoalProjection {
  const { goal, type } = draft
  const isMaintain = type === "maintain"
  const toShown = (kg: number) => toDisplayValue("weightKg", kg, units)
  const recent = addDays(today, -HISTORY_DAYS)
  const start = draft.startDate < recent ? draft.startDate : recent
  const deadline = goal && effectiveDeadline(goal)
  const openEnd = addDays(
    today,
    Math.max(OPEN_DAYS, Math.round(daysBetween(start, today) / 3)),
  )
  const end = deadline === null ? openEnd : deadline > today ? deadline : today

  const stored = getStoredPoints(records, "weightKg", "%").filter(
    ({ date }) => date >= start && date <= today,
  )
  const points = stored.map((point) => ({
    ...point,
    value: toShown(point.value),
  }))
  const averages = getWeeklyAverages(stored, start).map((week) => ({
    ...week,
    average: toShown(week.average),
  }))
  // Without it the reference is an older weight, not today's.
  const hasAverage =
    sevenDayAverage(
      stored
        .filter(({ pending }) => !pending)
        .map(({ date, value }) => ({ date, weightKg: value })),
      today,
    ).weightKg !== null
  const { weekStartDate } = getWeekRange(today)
  // The goal is measured by the 7-day average, so it replaces the week still running.
  const weeks =
    hasAverage && currentWeightKg !== null
      ? [
          ...averages.filter((week) => week.weekStartDate !== weekStartDate),
          {
            average: toShown(currentWeightKg),
            count: 1,
            offset: daysBetween(start, today),
            weekEndDate: today,
            weekStartDate: TODAY_KEY,
          },
        ]
      : averages

  const range = goal && isMaintain ? maintainRange(goal, "weight") : null
  const edge = (goalId: string, kg: number): GoalLineSegment => ({
    goalId,
    points: [start, end].map((date) => ({ date, value: toShown(kg) })),
  })
  const goalLine = [
    ...(goal ? getGoalLine([goal], "weightKg", "%", start, end, units) : []),
    ...(range?.min != null ? [edge(BAND_BOTTOM_ID, range.min)] : []),
    ...(range?.max != null ? [edge(BAND_TOP_ID, range.max)] : []),
  ]
  const values = [
    ...points.map(({ value }) => value),
    ...weeks.map(({ average }) => average),
    ...goalLine.flatMap((line) => line.points.map(({ value }) => value)),
  ]
  const progress =
    goal && currentWeightKg !== null
      ? goalMetricStatus(goal, "weight", currentWeightKg, today)
      : null
  // On its first day a goal has nothing to be judged by, while a range can be left at any time.
  const hasStatus = hasAverage && (isMaintain || draft.startDate < today)

  return {
    axis: values.length > 0 ? getYAxis(values) : null,
    deadline,
    end,
    goalLine,
    points,
    remainingKg: isMaintain ? null : progress?.remaining || null,
    start,
    status: hasStatus && progress ? progress.status : null,
    toleranceKg: range?.margin ?? null,
    weeks,
  }
}
