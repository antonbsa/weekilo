import { describe, expect, it } from "vitest"

import {
  getGoalResult,
  type PastGoal,
} from "../../apps/web/src/routes/goal/lib/goal-result"

const goal = (overrides: Partial<PastGoal> = {}): PastGoal => ({
  deadline: null,
  endDate: "2026-05-30",
  id: "g1",
  startBodyFatPercentage: null,
  startDate: "2026-04-01",
  startMusclePercentage: null,
  startWaistCm: null,
  startWeightKg: 80,
  targetBodyFatPercentage: null,
  targetMusclePercentage: null,
  targetWaistCm: null,
  targetWeightKg: 75,
  toleranceKg: null,
  type: "lose",
  weeklyRateKg: null,
  ...overrides,
})

const maintain = goal({ targetWeightKg: 80, toleranceKg: 1, type: "maintain" })

describe("getGoalResult", () => {
  it("measures the goal by the average of the 7 days ending on its last day", () => {
    const { weight } = getGoalResult(goal(), [
      // The day before the window, and the day after the goal ended
      { date: "2026-05-23", weightKg: 90 },
      { date: "2026-05-24", weightKg: 78 },
      { date: "2026-05-30", weightKg: 77 },
      { date: "2026-05-31", weightKg: 60 },
    ])

    expect(weight).toMatchObject({
      final: 77.5,
      kind: "remaining",
      remaining: 2.5,
      start: 80,
      target: 75,
    })
  })

  it.each([
    ["Lose at its target", goal(), 75, "reached", null],
    ["Lose past its target", goal(), 74, "reached", null],
    ["Lose above its target", goal(), 75.4, "remaining", 0.4],
    [
      "Gain past its target",
      goal({ targetWeightKg: 85, type: "gain" }),
      86,
      "reached",
      null,
    ],
    [
      "Gain below its target",
      goal({ targetWeightKg: 85, type: "gain" }),
      82,
      "remaining",
      3,
    ],
    ["Maintain on the edge of its range", maintain, 81, "in_band", null],
    ["Maintain outside its range", maintain, 81.5, "out_of_band", null],
  ])("%s", (_, ended, weightKg, kind, remaining) => {
    expect(
      getGoalResult(ended, [{ date: "2026-05-30", weightKg }]).weight,
    ).toMatchObject({ kind, remaining })
  })

  it.each([
    ["passed before the end", "2026-05-01"],
    ["is still ahead", "2026-08-01"],
  ])("ignores a deadline that %s", (_, deadline) => {
    const result = (weightKg: number) =>
      getGoalResult(goal({ deadline }), [{ date: "2026-05-30", weightKg }])
        .weight

    expect(result(77)).toMatchObject({ kind: "remaining", remaining: 2 })
    expect(result(75)).toMatchObject({ kind: "reached" })
  })

  it("has no data without a weight in the last 7 days", () => {
    expect(
      getGoalResult(goal(), [
        { date: "2026-05-23", weightKg: 74 },
        { date: "2026-05-31", weightKg: 74 },
      ]).weight,
    ).toMatchObject({
      final: null,
      kind: "no_data",
      remaining: null,
      start: 80,
    })
  })

  it("gives each secondary target its own result, in Home's order", () => {
    const ended = goal({
      startBodyFatPercentage: 22,
      startMusclePercentage: 42,
      targetBodyFatPercentage: 18,
      targetMusclePercentage: 41,
      targetWaistCm: 85,
    })
    const { secondary } = getGoalResult(ended, [
      {
        bodyFatPercentage: 19.5,
        date: "2026-05-30",
        musclePercentage: 41.5,
        weightKg: 76,
      },
    ])

    expect(secondary).toEqual([
      {
        final: 19.5,
        kind: "remaining",
        metric: "bodyFat",
        remaining: 1.5,
        start: 22,
        target: 18,
      },
      {
        final: 41.5,
        kind: "reached",
        metric: "muscle",
        remaining: null,
        start: 42,
        target: 41,
      },
      {
        final: null,
        kind: "no_data",
        metric: "waist",
        remaining: null,
        start: null,
        target: 85,
      },
    ])
  })

  it("reads a crossed limit and a Maintain limit as a distance", () => {
    const crossed = getGoalResult(
      goal({ startMusclePercentage: 42, targetMusclePercentage: 41 }),
      [{ date: "2026-05-30", musclePercentage: 40, weightKg: 76 }],
    )
    const maintained = getGoalResult({ ...maintain, targetWaistCm: 85 }, [
      { date: "2026-05-30", waistCm: 87, weightKg: 80 },
    ])

    expect(crossed.secondary[0]).toMatchObject({
      kind: "remaining",
      remaining: 1,
    })
    expect(maintained.secondary[0]).toMatchObject({
      kind: "remaining",
      remaining: 2,
    })
  })
})
