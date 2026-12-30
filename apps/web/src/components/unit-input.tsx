import type { ComponentProps } from "react"

import { MaskedNumberInput } from "@/components/masked-number-input"
import { inputClass } from "@/components/ui/input"
import { cn } from "@/lib/utils"

type UnitInputProps = Omit<
  ComponentProps<typeof MaskedNumberInput>,
  "className" | "containerClassName" | "decimals"
> & {
  "aria-label"?: string
  /** At most two letters, the room the field keeps for it. */
  unit: string
}

/** A whole-number form field with its unit inside, so it is as wide as the fields and buttons around it. */
export function UnitInput({ unit, ...props }: UnitInputProps) {
  return (
    <div className="relative w-full min-w-0">
      <MaskedNumberInput
        className={cn(inputClass, "h-control pr-tap")}
        decimals={0}
        {...props}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 flex w-tap items-center pl-1 text-base text-muted-foreground"
        data-slot="input-unit"
      >
        {unit}
      </span>
    </div>
  )
}
