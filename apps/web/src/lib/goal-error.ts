import type { Language } from "@contracts/auth"
import type { ErrorParams } from "@contracts/http"
import { ApiError } from "@errors"
import { formatApiErrorMessage } from "@/lib/error-text"
import { numericField, type FieldKey } from "@/lib/numeric-field"
import type { Units } from "@/lib/units"

/** The field each failure's limits and current value are about. */
const ERROR_FIELDS: Record<
  string,
  FieldKey | ((params: ErrorParams | undefined) => FieldKey)
> = {
  GOAL_GAIN_TARGET_NOT_ABOVE_CURRENT: "weightKg",
  GOAL_LOSE_TARGET_NOT_BELOW_CURRENT: "weightKg",
  GOAL_SECONDARY_TARGET_EQUALS_CURRENT: secondaryErrorField,
  GOAL_SECONDARY_TARGET_OUT_OF_RANGE: secondaryErrorField,
  GOAL_TARGET_WEIGHT_OUT_OF_RANGE: "weightKg",
  GOAL_WEEKLY_RATE_TOO_SMALL: "weeklyRateKg",
}

function secondaryErrorField(params: ErrorParams | undefined): FieldKey {
  return params?.metric === "waist"
    ? "waistCm"
    : params?.metric === "muscle"
      ? "musclePercentage"
      : "bodyFatPercentage"
}

/**
 * The failure's params in the account's units: the domain states limits and current values in kg and cm, which the message shows with `unit`.
 */
export function goalErrorParams(
  failure: { code: string; params?: ErrorParams },
  units: Units,
): ErrorParams | undefined {
  const { params } = failure
  const entry = ERROR_FIELDS[failure.code]

  if (entry === undefined) {
    return params
  }

  const field = numericField(
    typeof entry === "function" ? entry(params) : entry,
    units,
  )
  const { max, min } = field.limit
  const shown: ErrorParams = { ...params, unit: field.input.unit }

  if (params?.min !== undefined) {
    shown.min = min ?? Number(params.min)
  }

  if (params?.max !== undefined) {
    shown.max = max ?? Number(params.max)
  }

  if (params?.current !== undefined) {
    shown.current = field.shown(Number(params.current)) ?? params.current
  }

  return shown
}

/** What a failed goal save says, with the values of a refusal in the account's units. */
export function formatGoalSaveError(
  language: Language,
  error: unknown,
  units: Units,
): string {
  return formatApiErrorMessage(
    language,
    error instanceof ApiError
      ? new ApiError({
          ...error.details,
          params: goalErrorParams(error, units),
        })
      : error,
  )
}
