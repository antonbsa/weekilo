import { useMemo, useState, type ReactNode } from "react"
import { Navigate, useParams } from "react-router"

import { OriginBackLink } from "@/components/back-link"
import { Button } from "@/components/busy-button"
import { LoadError } from "@/components/load-error"
import { MetricIcon } from "@/components/metric-icon"
import { PageTitle } from "@/components/page-title"
import { SectionTitle } from "@/components/section-title"
import { Skeleton } from "@/components/skeleton"
import { Card } from "@/components/ui/card"
import { useDeleteGoal, useGoalHistory } from "@/hooks/use-goal"
import { useIsWideScreen } from "@/hooks/use-is-wide-screen"
import { useLanguage } from "@/hooks/use-language"
import { useTrends } from "@/hooks/use-measurements"
import { useRefreshOnResume } from "@/hooks/use-refresh-on-resume"
import { useLeavePage } from "@/hooks/use-tab-navigate"
import { useUnits } from "@/hooks/use-units"
import { formatDayMonth } from "@/lib/date-format"
import { formatLoadErrorMessage } from "@/lib/error-text"
import { goalTargetSummary } from "@/lib/goal-summary"
import { OVERVIEW_CATALOG_KEYS } from "@/lib/overview"
import { DeleteGoal } from "@/routes/goal/components/delete-goal"
import { GoalAmount } from "@/routes/goal/components/goal-amount"
import { GoalColumns } from "@/routes/goal/components/goal-columns"
import { GoalFacts } from "@/routes/goal/components/goal-facts"
import { GoalOutcome } from "@/routes/goal/components/goal-outcome"
import { WayLine } from "@/routes/goal/components/way-line"
import { WeightChartCard } from "@/routes/goal/components/weight-chart-card"
import {
  goalDuration,
  goalPaceFacts,
  goalPeriod,
} from "@/routes/goal/lib/goal-labels"
import { getPastProjection } from "@/routes/goal/lib/goal-projection"
import {
  getGoalResult,
  isPastGoal,
  showGoalResult,
  type GoalResultRow,
  type PastGoal,
} from "@/routes/goal/lib/goal-result"

const GOAL_PATH = "/goal"

/** A goal that ended: how it ended, its period, the weight over it and the other targets (ADR 0087). */
export function PastGoalScreen() {
  const { language, t } = useLanguage()
  const { id } = useParams()
  const leavePage = useLeavePage()
  const history = useGoalHistory()
  const trends = useTrends()
  const deletion = useDeleteGoal()
  // Kept on screen until the page is left, since the refreshed list no longer has it.
  const [deleting, setDeleting] = useState<PastGoal | null>(null)
  const goal = deleting ?? history.data?.find((item) => item.id === id)

  function reload() {
    history.refetch()
    trends.refetch()
  }

  useRefreshOnResume(reload)

  if (goal && isPastGoal(goal)) {
    return (
      <>
        <OriginBackLink fallback={GOAL_PATH} />
        <PastGoalDetails goal={goal}>
          <DeleteGoal
            isDeleting={deletion.isPending}
            onConfirm={(onFailed) => {
              setDeleting(goal)
              deletion.mutate(goal.id, {
                onError: () => {
                  setDeleting(null)
                  onFailed()
                },
                onSuccess: () => leavePage(GOAL_PATH),
              })
            }}
          />
        </PastGoalDetails>
      </>
    )
  }

  if (goal) {
    return <Navigate replace to={GOAL_PATH} />
  }

  // The stored list may be older than the goal, so it isn't missing until a request says so.
  const isLoading = history.isFetching

  return (
    <>
      <OriginBackLink fallback={GOAL_PATH} />
      <PageTitle>
        {t(
          isLoading || history.data === undefined
            ? "settings.goal.section"
            : "goal.past.notFound",
        )}
      </PageTitle>
      {isLoading ? (
        <Card aria-busy="true" className="grid gap-4 py-4">
          <Skeleton className="h-6 w-1/3" />
          <Skeleton className="h-control" />
        </Card>
      ) : history.data === undefined ? (
        <Card className="py-4">
          <LoadError
            message={formatLoadErrorMessage(language, history.error)}
            onRetry={reload}
          />
        </Card>
      ) : (
        <Button onClick={() => leavePage(GOAL_PATH)} type="button">
          {t("goal.past.back")}
        </Button>
      )}
    </>
  )
}

function PastGoalDetails({
  children,
  goal,
}: {
  children: ReactNode
  goal: PastGoal
}) {
  const { language, t } = useLanguage()
  const units = useUnits()
  const isWide = useIsWideScreen()
  const trends = useTrends()
  const records = trends.data?.points
  const result = useMemo(
    () => (records ? getGoalResult(goal, records) : null),
    [goal, records],
  )
  const finalKg = result?.weight.final ?? null
  const projection = useMemo(
    () => getPastProjection({ finalKg, goal, records: records ?? [], units }),
    [finalKg, goal, records, units],
  )
  const weight = result && showGoalResult(language, result.weight, t, units)
  const secondary =
    result?.secondary.map((row) => showGoalResult(language, row, t, units)) ??
    []

  return (
    <>
      <PageTitle>{goalTargetSummary(language, goal, t, units)}</PageTitle>
      <GoalColumns
        chart={
          <>
            {isWide ? null : (
              <SectionTitle>{t("settings.fields.field.weightKg")}</SectionTitle>
            )}
            <WeightChartCard
              label={t("settings.fields.field.weightKg")}
              projection={projection}
              summary={
                isWide && weight
                  ? () => (
                      <Way
                        goal={goal}
                        isReached={result.weight.kind !== "remaining"}
                        row={weight}
                      />
                    )
                  : undefined
              }
              today={null}
            />
          </>
        }
        lead={
          <Card className="grid gap-4 py-4">
            {weight ? (
              <ResultValues row={weight} />
            ) : trends.isError ? null : (
              <Skeleton className="h-control" />
            )}
            <div className="border-t border-border pt-4">
              <GoalFacts
                facts={[
                  {
                    label: t("goal.past.period"),
                    value: goalPeriod(language, goal, t),
                  },
                  {
                    label: t("goal.past.duration"),
                    value: goalDuration(goal, t),
                  },
                  ...goalPaceFacts(language, goal, t, units),
                ]}
              />
            </div>
          </Card>
        }
      >
        {secondary.length > 0 ? (
          <>
            <SectionTitle>{t("goal.others.title")}</SectionTitle>
            <Card className="divide-y divide-border">
              {secondary.map((row) => (
                <div className="py-4" key={row.metric}>
                  <ResultValues row={row} />
                </div>
              ))}
            </Card>
          </>
        ) : null}
        {children}
      </GoalColumns>
    </>
  )
}

/** A metric with how it ended, over its start, final value and target. */
function ResultValues({ row }: { row: GoalResultRow }) {
  const { t } = useLanguage()

  return (
    <div className="grid gap-3" data-slot="goal-result">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 className="flex items-baseline gap-1 text-sm text-muted-foreground">
          <MetricIcon metric={OVERVIEW_CATALOG_KEYS[row.metric]} />
          {row.label}
        </h2>
        <GoalOutcome outcome={row.outcome} />
      </div>
      <div className="grid grid-cols-3 gap-2">
        <GoalAmount
          label={t("goal.past.start")}
          unit={row.unit}
          value={row.start}
        />
        <GoalAmount
          label={t("goal.past.final")}
          unit={row.unit}
          value={row.final}
        />
        <GoalAmount
          label={t("goal.preview.target")}
          unit={row.unit}
          value={row.target}
        />
      </div>
    </div>
  )
}

/** Wide screens' line over the chart: the way from the start to the final weight, and what was left to the target. */
function Way({
  goal,
  isReached,
  row,
}: {
  goal: PastGoal
  isReached: boolean
  row: GoalResultRow
}) {
  const { language, t } = useLanguage()
  const on = (date: string) =>
    t("goal.preview.on", { date: formatDayMonth(language, date) })

  return (
    <div className="flex items-start justify-between gap-4">
      <GoalAmount
        label={on(goal.startDate)}
        unit={row.unit}
        value={row.start}
      />
      {row.outcome.kind === null ? null : <WayLine kind="walked" />}
      <GoalAmount label={on(goal.endDate)} unit={row.unit} value={row.final} />
      {isReached ? null : <WayLine kind="left" />}
      <GoalAmount
        label={t("goal.preview.target")}
        unit={row.unit}
        value={row.target}
      />
    </div>
  )
}
