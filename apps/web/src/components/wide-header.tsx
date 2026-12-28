import type { ReactNode } from "react"

import { useIsScrolled } from "@/hooks/use-is-scrolled"
import { cn } from "@/lib/utils"

/** The header of a form page on wide screens: one row with the title, status badges and both actions, in place of a footer. */
export function WideHeader({
  badges,
  cancel,
  submit,
  title,
}: {
  badges?: ReactNode
  cancel: ReactNode
  submit?: ReactNode
  title: ReactNode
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
        {title}
        <div className="flex min-w-0 flex-1 items-center gap-2">{badges}</div>
        {cancel}
        {submit}
      </div>
    </header>
  )
}
