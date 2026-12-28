import { CalendarX } from "@phosphor-icons/react/dist/csr/CalendarX"
import { Check } from "@phosphor-icons/react/dist/csr/Check"
import { ClockCountdown } from "@phosphor-icons/react/dist/csr/ClockCountdown"
import { FastForward } from "@phosphor-icons/react/dist/csr/FastForward"
import { Flag } from "@phosphor-icons/react/dist/csr/Flag"
import { SealCheck } from "@phosphor-icons/react/dist/csr/SealCheck"
import { Target } from "@phosphor-icons/react/dist/csr/Target"

import { toneBadgeClass } from "@/components/tone-class"
import type { GoalStatusKind } from "@contracts/goals"
import type { GoalTone } from "@/lib/goal-tone"
import { cn } from "@/lib/utils"

const STATUS_ICON_SIZE = 14

const STATUS_ICON: Record<GoalStatusKind, typeof Check> = {
  ahead: FastForward,
  behind: ClockCountdown,
  deadline_passed: CalendarX,
  distance_only: Flag,
  in_band: Target,
  on_pace: Check,
  out_of_band: Target,
  reached: SealCheck,
}

export function StatusIcon({ kind }: { kind: GoalStatusKind }) {
  const StatusGlyph = STATUS_ICON[kind]

  return <StatusGlyph aria-hidden size={STATUS_ICON_SIZE} weight="bold" />
}

export function StatusPill({
  label,
  kind,
  tone,
}: {
  kind: GoalStatusKind
  label: string
  tone: GoalTone
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium whitespace-nowrap",
        toneBadgeClass[tone],
      )}
      data-slot="overview-status"
      data-tone={tone}
    >
      <StatusIcon kind={kind} />
      {label}
    </span>
  )
}
