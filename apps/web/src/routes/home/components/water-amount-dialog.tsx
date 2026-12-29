import { useState, type SubmitEvent } from "react"

import { MlField } from "@/components/ml-field"
import {
  FormSheet,
  FormSheetClose,
  FormSheetContent,
  FormSheetForm,
  FormSheetLayout,
  FormSheetSubmit,
} from "@/components/ui/form-sheet"
import { useLanguage } from "@/hooks/use-language"
import { formatDisplayNumber } from "@/lib/number-format"
import { parseMlDigits } from "@/lib/water-amount"
import { WATER_LOG_MAX_ML, WATER_LOG_MIN_ML } from "@domain/water"

type WaterAmountDialogProps = {
  /** The failure of the last save, shown next to the field. */
  error: string
  isSaving: boolean
  onOpenChange: (open: boolean) => void
  onSave: (amountMl: number) => void
  open: boolean
}

/** Adds an amount that is none of the Containers; mounted only while open, so each opening starts empty. */
export function WaterAmountDialog({
  onOpenChange,
  open,
  ...form
}: WaterAmountDialogProps) {
  return (
    <FormSheet onOpenChange={onOpenChange} open={open}>
      <FormSheetContent aria-describedby={undefined}>
        <AmountForm {...form} />
      </FormSheetContent>
    </FormSheet>
  )
}

function AmountForm({
  error: saveError,
  isSaving,
  onSave,
}: Omit<WaterAmountDialogProps, "onOpenChange" | "open">) {
  const { language, t } = useLanguage()
  const [digits, setDigits] = useState("")
  const [showError, setShowError] = useState(false)
  const amountMl = parseMlDigits(digits, WATER_LOG_MIN_ML, WATER_LOG_MAX_ML)
  const error =
    showError && amountMl === null
      ? t("water.amountRange", {
          max: formatDisplayNumber(language, WATER_LOG_MAX_ML),
          min: formatDisplayNumber(language, WATER_LOG_MIN_ML),
        })
      : saveError

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setShowError(true)

    if (amountMl !== null && !isSaving) {
      onSave(amountMl)
    }
  }

  return (
    <FormSheetForm onSubmit={handleSubmit}>
      <FormSheetLayout
        action={
          <FormSheetSubmit
            busy={isSaving}
            busyLabel={t("common.saving")}
            disabled={isSaving}
          >
            {t("common.add")}
          </FormSheetSubmit>
        }
        cancel={
          <FormSheetClose disabled={isSaving}>
            {t("common.cancel")}
          </FormSheetClose>
        }
        title={t("water.otherAmount")}
      >
        <MlField
          digits={digits}
          error={error}
          hideLabel
          id="field-water-amount"
          label={t("water.otherAmount")}
          maxDigits={4}
          onDigitsChange={setDigits}
        />
      </FormSheetLayout>
    </FormSheetForm>
  )
}
