import type { Goal } from "@contracts/goals"
import { getGoalLine, type GoalLineSegment } from "@/lib/goal-line"
import type { MarkedTrendPoint } from "@/lib/outbox-overlay"
import {
  getPeriodAverage,
  getStoredPoints,
  getTrendMetric,
  getTrendWindow,
  getWeeklyAverages,
  toShownValue,
  MIN_TREND_POINTS,
  type TrendMetric,
  type TrendMetricKey,
  type TrendPeriod,
  type TrendUnit,
  type TrendWindow,
  type WeeklyAverage,
} from "@/lib/trend-metrics"
import type { Units } from "@/lib/units"

export type MetricTrend = {
  /** Of the whole period; null while every record waits to sync. */
  average: number | null
  goalLine: GoalLineSegment[]
  /** False with too few records in the period to draw or average. */
  hasEnough: boolean
  metric: TrendMetric
  weeks: WeeklyAverage[]
  window: TrendWindow
}

/** Everything drawn for one averaged metric over a period: Trends on narrow screens and Home on wide ones both read it here, so they can't disagree. */
export function getMetricTrend({
  goals,
  metricKey,
  period,
  points,
  today,
  unit,
  units,
}: {
  goals: readonly Goal[]
  metricKey: TrendMetricKey
  period: TrendPeriod
  points: MarkedTrendPoint[]
  today: string
  unit: TrendUnit
  units: Units
}): MetricTrend {
  const stored = getTrendWindow(
    getStoredPoints(points, metricKey, unit),
    period,
    today,
  )
  const toShown = (value: number) => toShownValue(metricKey, unit, value, units)
  const window = {
    ...stored,
    points: stored.points.map((point) => ({
      ...point,
      value: toShown(point.value),
    })),
  }
  const average = getPeriodAverage(stored.points)

  return {
    average: average === null ? null : toShown(average),
    goalLine: getGoalLine(
      goals,
      metricKey,
      unit,
      window.start,
      window.end,
      units,
    ),
    hasEnough: window.points.length >= MIN_TREND_POINTS,
    metric: getTrendMetric(metricKey, unit, units),
    weeks: getWeeklyAverages(stored.points, stored.start).map((week) => ({
      ...week,
      average: toShown(week.average),
    })),
    window,
  }
}
