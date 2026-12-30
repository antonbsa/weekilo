import {
  validateGoalAgainstStart,
  validateGoalInput,
  type GoalField,
  type GoalValidation,
  type StartBound,
} from "@domain/goal"
import type { Goal, GoalMetricValues, GoalType } from "@contracts/goals"
import { isWithinMeasurementLimit } from "@domain/measurement"
import type { MessageKey } from "@domain/messages"
import {
  goalField,
  secondaryTargets,
  type SecondaryTargetKey,
} from "@/routes/goal/edit/lib/goal-fields"
import {
  DRAFT_GOAL_ID,
  type GoalDraft,
} from "@/routes/goal/lib/goal-projection"
import { METRIC_UNITS, type Units } from "@/lib/units"

export type GoalPaceChoice = "none" | "deadline" | "rate"

/** Masked digits per field and the deadline and start as ISO dates, "" when unset; an empty secondary target means none. */
export type GoalFormState = {
  deadline: string
  paceChoice: GoalPaceChoice
  rateDigits: string
  secondaryDigits: Record<SecondaryTargetKey, string>
  startDate: string
  toleranceDigits: string
  type: GoalType
  weightDigits: string
}

export const GOAL_TYPE_OPTIONS: Array<{ label: MessageKey; value: GoalType }> =
  [
    { label: "goal.type.lose", value: "lose" },
    { label: "goal.type.gain", value: "gain" },
    { label: "goal.type.maintain", value: "maintain" },
  ]

export const GOAL_PACE_OPTIONS: Array<{
  label: MessageKey
  value: GoalPaceChoice
}> = [
  // "No deadline" wraps at 320 px, so the option reads "None"
  { label: "goal.pace.none", value: "none" },
  { label: "goal.pace.deadline", value: "deadline" },
  { label: "goal.pace.rate", value: "rate" },
]

/** @param startDate the goal's start, today for a new goal */
export function emptyGoalForm(startDate = ""): GoalFormState {
  return {
    deadline: "",
    paceChoice: "none",
    rateDigits: "",
    secondaryDigits: {
      bodyFatPercentage: "",
      musclePercentage: "",
      waistCm: "",
    },
    startDate,
    toleranceDigits: "",
    type: "lose",
    weightDigits: "",
  }
}

/** The form's starting state for editing an existing goal. */
export function goalToForm(
  goal: Goal,
  units: Units = METRIC_UNITS,
): GoalFormState {
  const secondaryDigits = emptyGoalForm().secondaryDigits

  for (const { field, goalField, key } of secondaryTargets(units)) {
    secondaryDigits[key] = field.digits(goal[goalField])
  }

  return {
    deadline: goal.deadline ?? "",
    paceChoice:
      goal.deadline !== null
        ? "deadline"
        : goal.weeklyRateKg !== null
          ? "rate"
          : "none",
    rateDigits: goalField("weeklyRateKg", units).digits(goal.weeklyRateKg),
    secondaryDigits,
    startDate: goal.startDate,
    toleranceDigits: goalField("toleranceKg", units).digits(goal.toleranceKg),
    type: goal.type,
    weightDigits: goalField("weightKg", units).digits(goal.targetWeightKg),
  }
}

/**
 * Maintain has no pace, so choosing it clears the pace and sets the target to the current weight when there is one; leaving it drops the tolerance, which only Maintain uses.
 * @param currentWeightKg today's start reference, whatever the form's start date
 */
export function setGoalType(
  state: GoalFormState,
  type: GoalType,
  currentWeightKg: number | null = null,
  units: Units = METRIC_UNITS,
): GoalFormState {
  if (type === "maintain") {
    return {
      ...state,
      deadline: "",
      paceChoice: "none",
      rateDigits: "",
      type,
      weightDigits:
        currentWeightKg === null
          ? state.weightDigits
          : goalField("weightKg", units).digits(currentWeightKg),
    }
  }

  return { ...state, toleranceDigits: "", type }
}

export function setPaceChoice(
  state: GoalFormState,
  paceChoice: GoalPaceChoice,
): GoalFormState {
  return { ...state, paceChoice }
}

/** Whether the form differs from its starting state. */
export function isGoalDirty(
  state: GoalFormState,
  initial: GoalFormState,
): boolean {
  const { secondaryDigits, ...rest } = state
  const { secondaryDigits: initialSecondary, ...initialRest } = initial

  return (
    (Object.keys(rest) as Array<keyof typeof rest>).some(
      (key) => rest[key] !== initialRest[key],
    ) ||
    (Object.keys(secondaryDigits) as SecondaryTargetKey[]).some(
      (key) => secondaryDigits[key] !== initialSecondary[key],
    )
  )
}

/** The reference query's state as the draft needs it. */
type StartReferenceQuery = {
  data: GoalMetricValues | undefined
  isFetching: boolean
  isPlaceholderData: boolean
}

/**
 * The start reference the checks and the saved goal use: today's when the goal starts today, else the chosen day's.
 * Saving waits (`isLoading`) while that day's loads, and a placeholder from the previous day still counts as loading.
 */
export function resolveStartReference(input: {
  atStart: StartReferenceQuery
  startDate: string
  today: string
  todayReference: GoalMetricValues
}): { isLoading: boolean; startReference: GoalMetricValues | null } {
  const { atStart, startDate, today, todayReference } = input

  if (startDate === today) {
    return { isLoading: false, startReference: todayReference }
  }

  return {
    isLoading: atStart.isFetching || atStart.isPlaceholderData,
    startReference: atStart.data ?? null,
  }
}

/** The saved goal the form edits; its stored targets are what a field left as shown keeps. */
type SavedGoal = Pick<Goal, "deadline" | "startDate"> &
  Partial<
    Pick<
      Goal,
      | "targetBodyFatPercentage"
      | "targetMusclePercentage"
      | "targetWaistCm"
      | "targetWeightKg"
      | "toleranceKg"
      | "weeklyRateKg"
    >
  >

/** What the form checks beyond the domain: a deadline pace chosen with no date, which the domain sees as unset. */
type GoalFormOnlyFailure = {
  code: "GOAL_DEADLINE_REQUIRED"
  field: GoalField
  ok: false
  params?: undefined
}

export type GoalFormValidation = GoalValidation | GoalFormOnlyFailure

/**
 * Validates the form with the same rules the API runs, including the start checks when the reference is loaded, and returns the request body on success.
 * A pace the user chose but left empty is sent as 0, so the domain flags it instead of treating it as unset; an empty secondary target is none.
 */
export function validateGoalForm(
  state: GoalFormState,
  today: string,
  startReference: GoalMetricValues | null = null,
  minStart: StartBound | null = null,
  saved: SavedGoal | null = null,
  units: Units = METRIC_UNITS,
): GoalFormValidation {
  const draft: Record<string, unknown> = {
    targetWeightKg: goalField("weightKg", units).stored(
      state.weightDigits,
      saved?.targetWeightKg,
    ),
    toleranceKg: goalField("toleranceKg", units).stored(
      state.toleranceDigits,
      saved?.toleranceKg,
    ),
    type: state.type,
  }

  if (state.startDate !== "") {
    draft.startDate = state.startDate
  }

  if (state.paceChoice === "deadline") {
    if (state.deadline === "") {
      return { code: "GOAL_DEADLINE_REQUIRED", field: "deadline", ok: false }
    }

    draft.deadline = state.deadline
  } else if (state.paceChoice === "rate") {
    draft.weeklyRateKg =
      goalField("weeklyRateKg", units).stored(
        state.rateDigits,
        saved?.weeklyRateKg,
      ) ?? 0
  }

  for (const { field, goalField, key } of secondaryTargets(units)) {
    draft[goalField] = field.stored(
      state.secondaryDigits[key],
      saved?.[goalField],
    )
  }

  const result = validateGoalInput(draft, today, minStart, saved)

  return result.ok && startReference
    ? validateGoalAgainstStart(result.value, startReference)
    : result
}

/** The start picker's earliest day: `minStart`, or the active goal's own start when it is earlier (its first records were since deleted). */
export function earliestStart(
  minStart: StartBound | null,
  goal: Goal | null,
): string | null {
  if (minStart === null) {
    return null
  }

  return goal && goal.startDate < minStart.date ? goal.startDate : minStart.date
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
