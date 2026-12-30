import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field"
import { UnitInput } from "@/components/unit-input"

type MlFieldProps = {
  digits: string
  error: string
  hideLabel?: boolean
  hint?: string
  id: string
  label: string
  maxDigits: number
  onDigitsChange: (digits: string) => void
}

/** A labeled whole-millilitre input. */
export function MlField({
  digits,
  error,
  hideLabel = false,
  hint,
  id,
  label,
  maxDigits,
  onDigitsChange,
}: MlFieldProps) {
  return (
    <Field>
      <FieldLabel htmlFor={id} srOnly={hideLabel}>
        {label}
      </FieldLabel>
      <UnitInput
        aria-describedby={`${id}-hint ${id}-error`}
        aria-invalid={error ? true : undefined}
        digits={digits}
        id={id}
        maxDigits={maxDigits}
        onDigitsChange={onDigitsChange}
        unit="ml"
      />
      {hint ? (
        <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription>
      ) : null}
      <FieldError id={`${id}-error`} role={error ? "alert" : undefined}>
        {error}
      </FieldError>
    </Field>
  )
}
