import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

/** A weight of the goal under its name, with an optional status beside it. */
export function WeightAmount({
  align = "start",
  label,
  status,
  unit,
  value,
}: {
  align?: "start" | "end"
  label: string
  status?: ReactNode
  unit: string
  value: string
}) {
  return (
    <div className={cn("flex flex-col", align === "end" && "items-end")}>
      <span className="text-xs text-muted-foreground">{label}</span>
      <div className="flex items-center gap-3">
        <span className="text-xl font-semibold whitespace-nowrap tabular-nums">
          {value}{" "}
          <span className="text-xs font-normal text-muted-foreground">
            {unit}
          </span>
        </span>
        {status}
      </div>
    </div>
  )
}
