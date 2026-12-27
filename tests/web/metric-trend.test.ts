import * as fc from "fast-check"
import { describe, expect, it } from "vitest"

import type { Measurement } from "../../contracts/measurements"
import type { TrendPoint } from "../../contracts/trends"
import { addDays } from "../../domain/date"
import { WeekSummary } from "../../domain/week-summary"
import { getMetricTrend } from "../../apps/web/src/lib/metric-trend"
import { toDisplayValue, type Units } from "../../apps/web/src/lib/units"

const MONDAY = "2026-11-02"
const SUNDAY = "2026-11-08"
const IMPERIAL: Units = { length: "in", weight: "lb" }

type Day = { bodyFatPercentage: number; waistCm: number; weightKg: number }

const record = (day: Day, index: number) => ({
  alcohol: null,
  bmi: null,
  disposition: null,
  energy: null,
  jointPain: {},
  musclePercentage: null,
  offProtocol: null,
  restingMetabolismKcal: null,
  sick: null,
  sleepHours: null,
  ...day,
  date: addDays(MONDAY, index),
})

/** The week's average as Trends and wide Home's table show it, beside the server's average as Home's card shows it. */
function bothAverages(
  week: Day[],
  {
    metricKey,
    unit = "%",
    units = IMPERIAL,
  }: {
    metricKey: "bodyFatPercentage" | "waistCm" | "weightKg"
    unit?: "%" | "mass"
    units?: Units
  },
) {
  const points: TrendPoint[] = week.map(record)
  const { average, weeks } = getMetricTrend({
    goals: [],
    metricKey,
    period: "14",
    points,
    today: SUNDAY,
    unit,
    units,
  })
  const summary = WeekSummary.forRange(
    points as unknown as Measurement[],
    { weekEndDate: SUNDAY, weekStartDate: MONDAY },
    { currentDate: SUNDAY, heightCm: null, isCurrentWeek: true },
  )
  const key = unit === "mass" ? "bodyFatKg" : metricKey

  return {
    home: toDisplayValue(key, summary.averages[key] as number, units),
    period: average,
    trends: weeks[0].average,
  }
}

const days = (...weights: number[]): Day[] =>
  weights.map((weightKg) => ({ bodyFatPercentage: 20, waistCm: 80, weightKg }))

const tenths = (min: number, max: number) =>
  fc.integer({ max: max * 10, min: min * 10 }).map((value) => value / 10)
const anyWeek = fc.array(
  fc.record({
    bodyFatPercentage: tenths(10, 40),
    waistCm: tenths(60, 120),
    weightKg: tenths(50, 120),
  }),
  { maxLength: 7, minLength: 1 },
)

describe("getMetricTrend averages", () => {
  it("shows the week that used to read 148.0 lb as Home does", () => {
    expect(
      bothAverages(days(67.3, 67.2, 67.2, 67.2, 66.6), {
        metricKey: "weightKg",
      }),
    ).toEqual({ home: 147.9, period: 147.9, trends: 147.9 })
  })

  it.each([
    { metricKey: "weightKg" },
    { metricKey: "waistCm" },
    { metricKey: "bodyFatPercentage", unit: "mass" },
  ] as const)(
    "agrees with Home on any week of %o in lb and in",
    async (metric) => {
      await fc.assert(
        fc.property(anyWeek, (week) => {
          const { home, period, trends } = bothAverages(week, metric)

          expect(trends).toBe(home)
          expect(period).toBe(home)
        }),
        { numRuns: 500 },
      )
    },
  )

  it("keeps the 2 decimals of kg and cm", () => {
    const week = days(70.2, 70.3, 70.3)
    const units: Units = { length: "cm", weight: "kg" }

    expect(bothAverages(week, { metricKey: "weightKg", units })).toEqual({
      home: 70.27,
      period: 70.27,
      trends: 70.27,
    })
  })
})
