import * as z from "zod"

export const GoalType = z.enum(["lose", "gain", "maintain"])
export type GoalType = z.infer<typeof GoalType>

/** A weight goal version; it applies from `startDate` through `endDate` (null while active). Dates are YYYY-MM-DD. */
export const Goal = z.strictObject({
  id: z.string(),
  type: GoalType,
  targetWeightKg: z.number(),
  /** Maintain only. */
  toleranceKg: z.number().nullable(),
  deadline: z.string().nullable(),
  weeklyRateKg: z.number().nullable(),
  targetBodyFatPercentage: z.number().nullable(),
  targetMusclePercentage: z.number().nullable(),
  targetWaistCm: z.number().nullable(),
  startWeightKg: z.number(),
  startBodyFatPercentage: z.number().nullable(),
  startMusclePercentage: z.number().nullable(),
  startWaistCm: z.number().nullable(),
  startDate: z.string(),
  endDate: z.string().nullable(),
})
export type Goal = z.infer<typeof Goal>

/** The targets, pace and optional start date of a goal; start references are computed server-side at that date. Absent or null means unset. */
export const GoalInput = z.strictObject({
  type: GoalType,
  targetWeightKg: z.number(),
  toleranceKg: z.number().nullable().optional(),
  deadline: z.string().nullable().optional(),
  weeklyRateKg: z.number().nullable().optional(),
  targetBodyFatPercentage: z.number().nullable().optional(),
  targetMusclePercentage: z.number().nullable().optional(),
  targetWaistCm: z.number().nullable().optional(),
  startDate: z.string().nullable().optional(),
})
export type GoalInput = z.infer<typeof GoalInput>

/** Whether a save changes the active goal or starts another one. */
export const GoalIntent = z.enum(["adjust", "new"])
export type GoalIntent = z.infer<typeof GoalIntent>

/** Body of `PUT /api/goal`. An absent `startDate` means today, or the active goal's own start when adjusting. */
export const GoalSaveInput = GoalInput.extend({ intent: GoalIntent })
export type GoalSaveInput = z.infer<typeof GoalSaveInput>

/** What an agent sends to save a goal: only the values to change when adjusting, all of them for a new goal. It can't move the start. */
export const GoalChange = GoalInput.omit({ startDate: true })
  .partial()
  .extend({ intent: GoalIntent })
export type GoalChange = z.infer<typeof GoalChange>

/** Result of the MCP tool `save_goal`; `previousGoal` is the active goal as it was before, null when there was none. */
export const GoalChangeResponse = z.strictObject({
  goal: Goal,
  previousGoal: Goal.nullable(),
})
export type GoalChangeResponse = z.infer<typeof GoalChangeResponse>

/** Result of the MCP tool `end_goal`: the goal as it was, and its last day, null when it started today and was removed. */
export const GoalEndResponse = z.strictObject({
  previousGoal: Goal,
  endDate: z.string().nullable(),
})
export type GoalEndResponse = z.infer<typeof GoalEndResponse>

/** The metric values a goal reads from a day or a window; null when there is none. */
export const GoalMetricValues = z.strictObject({
  weightKg: z.number().nullable(),
  bodyFatPercentage: z.number().nullable(),
  musclePercentage: z.number().nullable(),
  waistCm: z.number().nullable(),
})
export type GoalMetricValues = z.infer<typeof GoalMetricValues>

/** The earliest day a goal may start and why: the first weight record, or the day after the latest closed goal ended, whichever is later. */
export const GoalStartBound = z.strictObject({
  date: z.string(),
  reason: z.enum(["first_weight", "previous_goal"]),
})
export type GoalStartBound = z.infer<typeof GoalStartBound>

/** Response of `GET /api/goal`. `startReference` is what a goal starting on the requested date (default today) would start from, so the form can check and prefill against it; `minStart` is the earliest allowed start, null when unbounded. */
export const GoalResponse = z.strictObject({
  goal: Goal.nullable(),
  startReference: GoalMetricValues,
  minStart: GoalStartBound.nullable(),
})
export type GoalResponse = z.infer<typeof GoalResponse>

/** Response of `PUT /api/goal`. */
export const GoalSaveResponse = z.strictObject({ goal: Goal })
export type GoalSaveResponse = z.infer<typeof GoalSaveResponse>

/** Response of `GET /api/goals`, ordered by `startDate` ascending, and of the MCP tool `list_goals`. */
export const GoalListResponse = z.strictObject({ items: z.array(Goal) })
export type GoalListResponse = z.infer<typeof GoalListResponse>

export const GoalMetric = z.enum(["weight", "bodyFat", "muscle", "waist"])
export type GoalMetric = z.infer<typeof GoalMetric>

export const GoalStatusKind = z.enum([
  "reached",
  "deadline_passed",
  "ahead",
  "on_pace",
  "behind",
  "in_band",
  "out_of_band",
  "distance_only",
])
export type GoalStatusKind = z.infer<typeof GoalStatusKind>

/** Computed on demand, never stored. `remaining` is the absolute distance to the target (0 once reached); `expected` is today's value on the line to the target, when there is a pace. */
export const GoalMetricStatus = z.strictObject({
  status: GoalStatusKind,
  remaining: z.number(),
  expected: z.number().nullable(),
})
export type GoalMetricStatus = z.infer<typeof GoalMetricStatus>
