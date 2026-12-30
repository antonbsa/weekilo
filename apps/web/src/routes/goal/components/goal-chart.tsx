import { useMemo } from "react"

import { StatusPill } from "@/components/goal-status-pill"
import { useLanguage } from "@/hooks/use-language"
import { useTrends } from "@/hooks/use-measurements"
import { useUnits } from "@/hooks/use-units"
import { formatDayMonth, formatDisplayDateFromIso } from "@/lib/date-format"
import { GOAL_STATUS_LABEL_KEY, getStatusTone } from "@/lib/goal-tone"
import { formatFixed } from "@/lib/number-format"
import { toDisplayValue } from "@/lib/units"
import { GoalAmount } from "@/routes/goal/components/goal-amount"
import { WayLine } from "@/routes/goal/components/way-line"
import { WeightChartCard } from "@/routes/goal/components/weight-chart-card"
import { startReferenceLabel } from "@/routes/goal/lib/goal-labels"
import {
  getGoalProjection,
  type GoalDraft,
} from "@/routes/goal/lib/goal-projection"

/** The weight so far and the way to the target, redrawn as `draft` changes. */
export function GoalChart({
  currentWeightKg,
  draft,
  hasSummary = true,
  label,
  today,
}: {
  /** Today's start reference: the 7-day average, or the latest weight. */
  currentWeightKg: number | null
  /** Memoized by the caller, so only a change in the goal moves the chart. */
  draft: GoalDraft
  /** Off where the screen already says the same beside the chart. */
  hasSummary?: boolean
  label: string
  today: string
}) {
  const units = useUnits()
  const records = useTrends().data?.points
  const projection = useMemo(
    () =>
      getGoalProjection({
        currentWeightKg,
        draft,
        records: records ?? [],
        today,
        units,
      }),
    [currentWeightKg, draft, records, today, units],
  )

  return (
    <WeightChartCard
      label={label}
      projection={projection}
      summary={
        hasSummary
          ? (isRoomy) => (
              <Summary
                currentWeightKg={currentWeightKg}
                draft={draft}
                isRoomy={isRoomy}
                projection={projection}
                today={today}
              />
            )
          : undefined
      }
      today={today}
    />
  )
}

/** The start, the current weight with its status, and the target, joined by the way between them. */
function Summary({
  currentWeightKg,
  draft,
  isRoomy,
  projection,
  today,
}: {
  currentWeightKg: number | null
  draft: GoalDraft
  isRoomy: boolean
  projection: ReturnType<typeof getGoalProjection>
  today: string
}) {
  const { language, t } = useLanguage()
  const units = useUnits()
  const { deadline, remainingKg, status, toleranceKg } = projection
  const show = (kg: number | null) =>
    kg === null
      ? "—"
      : formatFixed(language, toDisplayValue("weightKg", kg, units), 1)
  const statusLabel = status && GOAL_STATUS_LABEL_KEY[status]
  const hasStart =
    isRoomy && draft.type !== "maintain" && draft.startDate < today

  return (
    <div className="flex items-start justify-between gap-4">
      {hasStart ? (
        <GoalAmount
          label={startReferenceLabel(language, draft.startDate, today, t)}
          unit={units.weight}
          value={show(draft.startWeightKg)}
        />
      ) : null}
      {hasStart && draft.startWeightKg !== null && currentWeightKg !== null ? (
        <WayLine kind="walked" />
      ) : null}
      <GoalAmount
        label={
          remainingKg === null
            ? t("goal.preview.current")
            : t("goal.chart.remaining", {
                unit: units.weight,
                value: show(remainingKg),
              })
        }
        status={
          status && statusLabel ? (
            <StatusPill
              kind={status}
              label={t(statusLabel)}
              tone={getStatusTone(status)}
            />
          ) : null
        }
        unit={units.weight}
        value={show(currentWeightKg)}
      />
      {draft.type !== "maintain" &&
      draft.goal !== null &&
      currentWeightKg !== null ? (
        <WayLine kind="left" />
      ) : null}
      <GoalAmount
        label={
          deadline !== null
            ? t("goal.chart.targetBy", {
                date:
                  deadline.slice(0, 4) === today.slice(0, 4)
                    ? formatDayMonth(language, deadline)
                    : formatDisplayDateFromIso(language, deadline),
              })
            : toleranceKg !== null
              ? t("goal.chart.targetRange", { tolerance: show(toleranceKg) })
              : t("goal.preview.target")
        }
        unit={units.weight}
        value={show(draft.goal?.targetWeightKg ?? null)}
      />
    </div>
  )
}
