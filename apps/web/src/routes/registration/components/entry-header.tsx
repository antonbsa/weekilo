import type { ReactNode } from "react"

import { useIsScrolled } from "@/routes/registration/hooks/use-is-scrolled"
import { cn } from "@/lib/utils"

/** Entry's header on wide screens: one row with the date, the status badges and both actions, in place of a footer. */
export function EntryHeader({
  badges,
  cancel,
  dateBar,
  submit,
}: {
  badges: ReactNode
  cancel: ReactNode
  dateBar: ReactNode
  submit: ReactNode
}) {
  const isScrolled = useIsScrolled()

  return (
    <header
      className={cn(
        "sticky top-0 z-10 border-b bg-background px-gutter pt-safe-top",
        isScrolled ? "border-border" : "border-transparent",
      )}
    >
      <div className="flex items-center gap-2 pt-2 pb-3">
        {dateBar}
        <div className="flex min-w-0 flex-1 items-center gap-2">{badges}</div>
        {cancel}
        {submit}
      </div>
    </header>
  )
}
