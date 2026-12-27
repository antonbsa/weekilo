import type { ComponentProps, ReactNode } from "react"

import { Button as UiButton } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"

type ButtonProps = ComponentProps<typeof UiButton> & {
  busy?: boolean
  busyLabel?: string
  reserveLabel?: string
}

/**
 * Shows `busyLabel` after a spinner while `busy`; both labels stay in one grid cell so the width is the wider of the two.
 * @param reserveLabel another busy label whose width it also keeps, for a button that changes labels.
 */
export function BusyLabel({
  busy,
  busyLabel,
  children,
  className,
  reserveLabel,
}: {
  busy: boolean
  busyLabel: string
  children: ReactNode
  className?: string
  reserveLabel?: string
}) {
  return (
    <span
      className={cn("inline-grid items-center justify-items-center", className)}
      data-slot="busy-label"
    >
      <span
        className={cn(
          "col-start-1 row-start-1 inline-flex items-center gap-2",
          busy ? "invisible" : "visible",
        )}
      >
        {children}
      </span>
      <span
        className={cn(
          "col-start-1 row-start-1 inline-flex items-center gap-2",
          busy ? "visible" : "invisible",
        )}
      >
        <Spinner />
        {busyLabel}
      </span>
      {reserveLabel ? (
        <span
          aria-hidden="true"
          className="invisible col-start-1 row-start-1 inline-flex items-center gap-2"
        >
          <Spinner />
          {reserveLabel}
        </span>
      ) : null}
    </span>
  )
}

export function Button({
  busy = false,
  busyLabel,
  children,
  className,
  reserveLabel,
  ...props
}: ButtonProps) {
  return (
    <UiButton className={className} {...props}>
      {busyLabel === undefined ? (
        children
      ) : (
        <BusyLabel
          busy={busy}
          busyLabel={busyLabel}
          reserveLabel={reserveLabel}
        >
          {children}
        </BusyLabel>
      )}
    </UiButton>
  )
}
