import type { Goal, GoalStatusKind } from "@contracts/goals"
import { goalDirection, goalMetricOf } from "@domain/goal"
import type { MessageKey } from "@domain/messages"
import type { VariationChip, WeeklyMetric } from "@/lib/dashboard-summary"

export type GoalTone = "neutral" | "toward" | "away"

/** The two weekly averages a chip compares; null when a week has no value. */
export type WeeklyPair = { current: number | null; previous: number | null }

/** Tone of a weekly variation chip against the goal (ADR 0054); neutral unless an active goal targets the metric and the value moved. */
export function getChipTone(
  metricKey: WeeklyMetric["key"],
  chip: VariationChip,
  { current, previous }: WeeklyPair,
  goal: Goal | null | undefined,
): GoalTone {
  const metric = goalMetricOf(metricKey)

  if (
    !goal ||
    !metric ||
    (chip.direction !== "up" && chip.direction !== "down")
  ) {
    return "neutral"
  }

  const direction = goalDirection(goal, metric)

  if (direction) {
    return chip.direction === direction ? "toward" : "away"
  }

  // Maintain weight has no direction: moving closer to the target is toward.
  if (metric !== "weight" || current === null || previous === null) {
    return "neutral"
  }

  const target = goal.targetWeightKg

  const change = Math.abs(target - current) - Math.abs(target - previous)

  return change < 0 ? "toward" : change > 0 ? "away" : "neutral"
}

const STATUS_TONE: Record<GoalStatusKind, GoalTone> = {
  ahead: "toward",
  behind: "away",
  deadline_passed: "neutral",
  distance_only: "neutral",
  in_band: "toward",
  on_pace: "toward",
  out_of_band: "away",
  reached: "toward",
}

/** Tone of a goal status. */
export function getStatusTone(status: GoalStatusKind): GoalTone {
  return STATUS_TONE[status]
}

/** What each goal status is called; none while only the distance is known. */
export const GOAL_STATUS_LABEL_KEY: Partial<
  Record<GoalStatusKind, MessageKey>
> = {
  ahead: "overview.status.ahead",
  behind: "overview.status.behind",
  deadline_passed: "overview.status.deadline_passed",
  in_band: "overview.status.in_band",
  on_pace: "overview.status.on_pace",
  out_of_band: "overview.status.out_of_band",
  reached: "overview.status.reached",
}
