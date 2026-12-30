import type { ReactNode } from "react"

import { useIsWideScreen } from "@/hooks/use-is-wide-screen"

/** A goal's page: one column on narrow screens, with the chart after `lead`; from 1024px the chart sits beside everything else and stays in view. */
export function GoalColumns({
  chart,
  children,
  lead,
}: {
  chart: ReactNode
  children?: ReactNode
  /** What the phone shows before the chart. */
  lead: ReactNode
}) {
  return useIsWideScreen() ? (
    <div className="grid grid-cols-goal items-start gap-x-4" data-width="full">
      <div>
        {lead}
        {children}
      </div>
      <div className="sticky top-4">{chart}</div>
    </div>
  ) : (
    <>
      {lead}
      {chart}
      {children}
    </>
  )
}
