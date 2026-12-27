import { EVENT_METRICS } from "@/lib/event-bars"
import {
  TREND_METRICS,
  TREND_PERIODS,
  type TrendPeriod,
  type TrendSelection,
} from "@/lib/trend-metrics"

const TREND_METRIC_STORAGE_KEY = "weekilo-trend-metric"
const TREND_PERIOD_STORAGE_KEY = "weekilo-trend-period"

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function save(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // Storage can be blocked; the choice still applies for this page view.
  }
}

/** The Trends metric kept on this device; anything unreadable or unknown is weight. */
export function getTrendMetricChoice(): TrendSelection {
  const stored = read(TREND_METRIC_STORAGE_KEY)

  return (
    [...TREND_METRICS, ...EVENT_METRICS].find(({ key }) => key === stored)
      ?.key ?? "weightKg"
  )
}

export function saveTrendMetricChoice(metric: TrendSelection) {
  save(TREND_METRIC_STORAGE_KEY, metric)
}

/** The period kept on this device, shared by Trends and wide Home; `fallback` is the screen's own default. */
export function getTrendPeriod(fallback: TrendPeriod): TrendPeriod {
  const stored = read(TREND_PERIOD_STORAGE_KEY)

  return TREND_PERIODS.find(({ value }) => value === stored)?.value ?? fallback
}

export function saveTrendPeriod(period: TrendPeriod) {
  save(TREND_PERIOD_STORAGE_KEY, period)
}
