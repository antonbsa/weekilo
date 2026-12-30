import type { Goal, GoalStatusKind, GoalType } from "@contracts/goals"
import type { TrendPoint } from "@contracts/trends"
import type { PastGoal } from "@/routes/goal/lib/goal-result"
import { addDays, daysBetween } from "@domain/date"
import {
  effectiveDeadline,
  goalMetricStatus,
  maintainRange,
  sevenDayAverage,
} from "@domain/goal"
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

/** Days of history shown before a goal that has just started. */
const HISTORY_DAYS = 28
/** The least the chart runs past today when the goal has no date to end on. */
const OPEN_DAYS = 14

export const DRAFT_GOAL_ID = "draft"
export const BAND_TOP_ID = "band-top"
export const BAND_BOTTOM_ID = "band-bottom"
/** The mark the weekly line ends on, the 7-day average of today or of a past goal's last day. */
export const TODAY_KEY = "today"

/** The goal a chart draws: a stored one, or the one being edited. */
export type GoalDraft = {
  /** The goal as saving now would define it, weight only; null while the target can't be drawn. */
  goal: Goal | null
  startDate: string
  startWeightKg: number | null
  type: GoalType
}

export function draftOfGoal(goal: Goal): GoalDraft {
  const { startDate, startWeightKg, type } = goal

  return { goal, startDate, startWeightKg, type }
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

type ProjectionInput = {
  /** Today's start reference: the 7-day average, or the latest weight. */
  currentWeightKg: number | null
  draft: GoalDraft
  records: Array<TrendPoint & { pending?: true }>
  today: string
  units: Units
}

/** The goal in force: some history before its start, and the way ahead of today. */
export function getGoalProjection(input: ProjectionInput): GoalProjection {
  const { draft, today } = input
  const recent = addDays(today, -HISTORY_DAYS)
  const start = draft.startDate < recent ? draft.startDate : recent
  const deadline = draft.goal && effectiveDeadline(draft.goal)
  const openEnd = addDays(
    today,
    Math.max(OPEN_DAYS, Math.round(daysBetween(start, today) / 3)),
  )
  const end = deadline === null ? openEnd : deadline > today ? deadline : today

  return project(input, start, end)
}

/** A goal that ended, over its own days: its last one takes the place of today. */
export function getPastProjection({
  finalKg,
  goal,
  records,
  units,
}: {
  /** The 7-day average on the goal's last day. */
  finalKg: number | null
  goal: PastGoal
  records: ProjectionInput["records"]
  units: Units
}): GoalProjection {
  return project(
    {
      currentWeightKg: finalKg,
      draft: draftOfGoal(goal),
      records,
      today: goal.endDate,
      units,
    },
    goal.startDate,
    goal.endDate,
  )
}

function project(
  { currentWeightKg, draft, records, today, units }: ProjectionInput,
  start: string,
  end: string,
): GoalProjection {
  const { goal, type } = draft
  const isMaintain = type === "maintain"
  const toShown = (kg: number) => toDisplayValue("weightKg", kg, units)
  const deadline = goal && effectiveDeadline(goal)
  const recorded = getStoredPoints(records, "weightKg", "%")
  const stored = recorded.filter(({ date }) => date >= start && date <= today)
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
      recorded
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
