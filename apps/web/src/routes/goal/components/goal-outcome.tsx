import { StatusPill } from "@/components/goal-status-pill"
import type { GoalResultRow } from "@/routes/goal/lib/goal-result"

/** How a past goal ended. Never green or amber: those follow the active goal, and a result isn't judged (ADR 0054). */
export function GoalOutcome({
  outcome: { kind, label },
}: {
  outcome: GoalResultRow["outcome"]
}) {
  return kind === null ? (
    <span className="py-1 text-xs text-muted-foreground">{label}</span>
  ) : (
    <StatusPill kind={kind} label={label} tone="neutral" />
  )
}
