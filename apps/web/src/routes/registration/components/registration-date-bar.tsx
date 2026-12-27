import { CaretLeft } from "@phosphor-icons/react/dist/csr/CaretLeft"
import { CaretRight } from "@phosphor-icons/react/dist/csr/CaretRight"

import { addDays } from "@domain/date"
import { useLanguage } from "@/hooks/use-language"
import { DatePickerSheet } from "@/components/date-picker-sheet"
import { IconButton } from "@/components/ui/icon-button"

type RegistrationDateBarProps = {
  /** Makes the date the screen's title, after both arrows so they stay put while its width changes. */
  asTitle?: boolean
  date: string
  /** While a write runs, since a refused one keeps the values of its date. */
  disabled: boolean
  onDateChange: (date: string) => void
  today: string
}

export function RegistrationDateBar({
  asTitle = false,
  date,
  disabled,
  onDateChange,
  today,
}: RegistrationDateBarProps) {
  const { t } = useLanguage()
  const previousDay = (
    <IconButton
      aria-label={t("entry.date.previous")}
      disabled={disabled}
      onClick={() => onDateChange(addDays(date, -1))}
      variant="outline"
    >
      <CaretLeft aria-hidden="true" weight="bold" />
    </IconButton>
  )
  const picker = (
    <DatePickerSheet
      asTitle={asTitle}
      date={date}
      disabled={disabled}
      onDateChange={onDateChange}
      today={today}
    />
  )
  const nextDay = (
    <IconButton
      aria-label={t("entry.date.next")}
      disabled={disabled || date >= today}
      onClick={() => onDateChange(addDays(date, 1))}
      variant="outline"
    >
      <CaretRight aria-hidden="true" weight="bold" />
    </IconButton>
  )

  return asTitle ? (
    <div className="flex items-center gap-2">
      {previousDay}
      {nextDay}
      <h1 className="ml-1">{picker}</h1>
    </div>
  ) : (
    <div className="flex items-center justify-between">
      {previousDay}
      {picker}
      {nextDay}
    </div>
  )
}
