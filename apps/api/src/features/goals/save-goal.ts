import { addDays } from "@domain/date"
import {
  hasSameTargets,
  isReplacedByNewGoal,
  keptStartReference,
  newGoalMinStart,
  startReference,
  validateGoalAgainstStart,
  validateGoalInput,
  type GoalMetricValues,
  type StartBound,
} from "@domain/goal"
import * as z from "zod"

import {
  GoalIntent,
  type Goal,
  type GoalChange,
  type GoalChangeResponse,
  type GoalInput,
  type GoalStartBound,
} from "@contracts/goals"
import type { NewGoal } from "../../db/repositories/goals"
import type { RequestRepositories } from "../../http/request-repositories"
import {
  createGoalValidationError,
  createNotFoundError,
  parseInput,
} from "../../http/request-validation"

type GoalRepositories = Pick<RequestRepositories, "goals" | "measurements">

/** The rest of the body stays raw, for the domain rules to answer with their own codes. */
const SaveIntent = z.looseObject({ intent: GoalIntent })

/** Adjusts the active goal or starts a new one, as the body's `intent` says (ADR 0084). `body` is the raw request body. */
export async function saveGoal(
  repositories: GoalRepositories,
  body: unknown,
  today: string,
): Promise<Goal> {
  // Never guessed: the wrong guess overwrites or ends a goal
  const input = parseInput(SaveIntent, body, "INVALID_GOAL_INTENT")

  return applySave(repositories, input, await loadCurrent(repositories), today)
}

/** Saves a goal from only the values an agent sends: adjusting keeps the others and the start. Answers also with the goal it changed. */
export async function changeGoal(
  repositories: GoalRepositories,
  change: GoalChange,
  today: string,
): Promise<GoalChangeResponse> {
  const current = await loadCurrent(repositories)
  const { active } = current
  const input =
    change.intent === "adjust" && active
      ? { ...targetsOf(active), ...change }
      : change

  return {
    goal: await applySave(repositories, input, current, today),
    previousGoal: active,
  }
}

function targetsOf(goal: Goal) {
  return {
    type: goal.type,
    targetWeightKg: goal.targetWeightKg,
    toleranceKg: goal.toleranceKg,
    deadline: goal.deadline,
    weeklyRateKg: goal.weeklyRateKg,
    targetBodyFatPercentage: goal.targetBodyFatPercentage,
    targetMusclePercentage: goal.targetMusclePercentage,
    targetWaistCm: goal.targetWaistCm,
    // Required, or a target left out here would be cleared by every adjustment
  } satisfies Required<Omit<GoalInput, "startDate">>
}

async function loadCurrent(repositories: GoalRepositories) {
  const [active, minStart] = await Promise.all([
    repositories.goals.getActive(),
    loadMinStart(repositories),
  ])

  return { active, minStart }
}

async function applySave(
  repositories: GoalRepositories,
  input: z.infer<typeof SaveIntent>,
  { active, minStart }: Awaited<ReturnType<typeof loadCurrent>>,
  today: string,
): Promise<Goal> {
  if (input.intent === "new") {
    return startGoal(repositories, input, active, minStart, today)
  }

  if (!active) {
    throw createNotFoundError("GOAL_NOT_FOUND")
  }

  return adjustGoal(repositories, input, active, minStart, today)
}

/** Overwrites the active goal; without a `startDate` it keeps its start. */
async function adjustGoal(
  repositories: GoalRepositories,
  body: Record<string, unknown>,
  active: Goal,
  minStart: GoalStartBound | null,
  today: string,
): Promise<Goal> {
  // A start dated ahead of today (the time zone moved back) isn't kept
  const keptStart = active.startDate < today ? active.startDate : today
  const input = parseGoal(
    { ...body, startDate: body.startDate ?? keptStart },
    today,
    minStart,
    active,
  )
  const startDate = input.startDate ?? today

  // Before the start checks, so records filled in since the start can't refuse an unchanged goal
  if (
    active.startDate < today &&
    startDate === active.startDate &&
    hasSameTargets(active, input)
  ) {
    return active
  }

  const reference = await loadStartReference(repositories, startDate, active)

  return repositories.goals.overwrite(
    active.id,
    toNewGoal(input, reference, startDate),
  )
}

/** Ends the active goal the day before the new one starts; one that started today is replaced instead. */
async function startGoal(
  repositories: GoalRepositories,
  body: Record<string, unknown>,
  active: Goal | null,
  minStart: GoalStartBound | null,
  today: string,
): Promise<Goal> {
  const input = parseGoal(
    body,
    today,
    newGoalMinStart(minStart, active, today),
    null,
  )
  const startDate = input.startDate ?? today
  const reference = await loadStartReference(repositories, startDate, null)
  const next = toNewGoal(input, reference, startDate)

  if (!active) {
    return repositories.goals.insert(next)
  }

  if (isReplacedByNewGoal(active, today)) {
    return repositories.goals.overwrite(active.id, next)
  }

  return repositories.goals.closeAndInsert(
    active.id,
    addDays(startDate, -1),
    next,
  )
}

function parseGoal(
  body: unknown,
  today: string,
  minStart: StartBound | null,
  saved: Goal | null,
): GoalInput {
  const parsed = validateGoalInput(body, today, minStart, saved)

  if (!parsed.ok) {
    throw createGoalValidationError(parsed)
  }

  return parsed.value
}

/** The first day a new goal may start: the later of the first weight record (weight is required, so the first record) and the day after the latest closed goal ended; null when neither exists. */
export async function loadMinStart(
  repositories: GoalRepositories,
): Promise<GoalStartBound | null> {
  const [firstWeightDate, endDate] = await Promise.all([
    repositories.measurements.firstDate(),
    repositories.goals.latestEndDate(),
  ])
  const afterPreviousGoal = endDate === null ? null : addDays(endDate, 1)

  if (
    afterPreviousGoal !== null &&
    (firstWeightDate === null || afterPreviousGoal >= firstWeightDate)
  ) {
    return { date: afterPreviousGoal, reason: "previous_goal" }
  }

  return firstWeightDate === null
    ? null
    : { date: firstWeightDate, reason: "first_weight" }
}

/** The start reference a goal starting on `date` gets; the `active` goal's own start keeps the values it was saved with. */
export async function loadStartReference(
  repositories: GoalRepositories,
  date: string,
  active: Goal | null,
): Promise<GoalMetricValues> {
  // Every record, because the per-metric fallbacks reach back before the date and, for secondary metrics, past it
  const records = await repositories.measurements.list()

  const reference = startReference(records, date)

  return active && date === active.startDate
    ? keptStartReference(reference, active)
    : reference
}

/** The goal to store, checked against its start reference. */
function toNewGoal(
  input: GoalInput,
  start: GoalMetricValues,
  startDate: string,
): NewGoal {
  const checked = validateGoalAgainstStart(input, start)

  if (!checked.ok) {
    throw createGoalValidationError(checked)
  }

  if (start.weightKg === null) {
    throw new Error("Start weight is checked by validateGoalAgainstStart")
  }

  return {
    type: input.type,
    targetWeightKg: input.targetWeightKg,
    toleranceKg: input.toleranceKg ?? null,
    deadline: input.deadline ?? null,
    weeklyRateKg: input.weeklyRateKg ?? null,
    targetBodyFatPercentage: input.targetBodyFatPercentage ?? null,
    targetMusclePercentage: input.targetMusclePercentage ?? null,
    targetWaistCm: input.targetWaistCm ?? null,
    startWeightKg: start.weightKg,
    startBodyFatPercentage: start.bodyFatPercentage,
    startMusclePercentage: start.musclePercentage,
    startWaistCm: start.waistCm,
    startDate,
  }
}
