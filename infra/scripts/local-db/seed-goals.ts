import type { Goal } from "../../../contracts/goals"
import { addDays } from "../../../domain/date"
import { startReference } from "../../../domain/goal"
import { startOfMondayWeek, toIsoDate } from "./dates"
import type { SeedMeasurement } from "./types"
import { seedIdPrefix } from "./types"

const ACTIVE_GOAL_WEEKS = 8
const PREVIOUS_GOAL_WEEKS = 13
const WEEKS_TO_DEADLINE = 4

/** The active goal and, when the history reaches further back than its start, the one it replaced. */
export function buildDefaultSeedGoals(
  measurements: SeedMeasurement[],
  today: Date,
  previousWeeks: number,
): Goal[] {
  const currentWeekStart = toIsoDate(startOfMondayWeek(today))
  const weeksAgo = (weeks: number) =>
    addDays(currentWeekStart, -7 * Math.min(weeks, previousWeeks))
  const activeStart = weeksAgo(ACTIVE_GOAL_WEEKS)
  const previousStart = weeksAgo(PREVIOUS_GOAL_WEEKS)

  // The targets put weight and waist on pace, body fat ahead and muscle behind, so every pace status shows at once.
  const active: Goal = {
    ...emptyGoal(measurements, activeStart),
    id: `${seedIdPrefix}goal`,
    targetWeightKg: 70,
    targetBodyFatPercentage: 14,
    targetMusclePercentage: 47,
    targetWaistCm: 80,
    deadline: addDays(currentWeekStart, 7 * WEEKS_TO_DEADLINE),
  }

  if (previousStart === activeStart) {
    return [active]
  }

  return [
    {
      ...emptyGoal(measurements, previousStart),
      id: `${seedIdPrefix}previous-goal`,
      targetWeightKg: 79,
      endDate: addDays(activeStart, -1),
    },
    active,
  ]
}

function emptyGoal(
  measurements: SeedMeasurement[],
  startDate: string,
): Omit<Goal, "id" | "targetWeightKg"> {
  const start = startReference(measurements, startDate)

  if (start.weightKg === null) {
    throw new Error(`No seeded weight on or before ${startDate}.`)
  }

  return {
    type: "lose",
    toleranceKg: null,
    deadline: null,
    weeklyRateKg: null,
    targetBodyFatPercentage: null,
    targetMusclePercentage: null,
    targetWaistCm: null,
    startWeightKg: start.weightKg,
    startBodyFatPercentage: start.bodyFatPercentage,
    startMusclePercentage: start.musclePercentage,
    startWaistCm: start.waistCm,
    startDate,
    endDate: null,
  }
}
