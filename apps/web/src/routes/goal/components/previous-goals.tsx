import { CaretRight } from "@phosphor-icons/react/dist/csr/CaretRight"
import { useMemo } from "react"
import { Link } from "react-router"

import { LoadError } from "@/components/load-error"
import { SectionTitle } from "@/components/section-title"
import { Skeleton } from "@/components/skeleton"
import { Card } from "@/components/ui/card"
import { useGoalHistory } from "@/hooks/use-goal"
import { useLanguage } from "@/hooks/use-language"
import { useTrends } from "@/hooks/use-measurements"
import { useTabNavigate } from "@/hooks/use-tab-navigate"
import { useUnits } from "@/hooks/use-units"
import { formatLoadErrorMessage } from "@/lib/error-text"
import { goalTargetSummary } from "@/lib/goal-summary"
import { GoalOutcome } from "@/routes/goal/components/goal-outcome"
import { goalPeriod } from "@/routes/goal/lib/goal-labels"
import {
  getGoalResult,
  getPastGoals,
  showGoalResult,
} from "@/routes/goal/lib/goal-result"

/** The goals that ended, newest first, each opening its own page. Renders nothing until there is one. */
export function PreviousGoals() {
  const { language, t } = useLanguage()
  const units = useUnits()
  const { originState, replace } = useTabNavigate()
  const history = useGoalHistory()
  const trends = useTrends()
  const records = trends.data?.points
  const goals = useMemo(() => getPastGoals(history.data ?? []), [history.data])
  const failed =
    (history.isError && history.data === undefined) ||
    (goals.length > 0 && trends.isError && records === undefined)

  if (!failed && goals.length === 0) {
    return null
  }

  return (
    <section aria-labelledby="previous-goals-title">
      <SectionTitle id="previous-goals-title">
        {t("goal.previous")}
      </SectionTitle>
      <Card className="divide-y divide-border">
        {failed ? (
          <LoadError
            className="py-4"
            message={formatLoadErrorMessage(
              language,
              history.data === undefined ? history.error : trends.error,
            )}
            onRetry={() => {
              history.refetch()
              trends.refetch()
            }}
          />
        ) : (
          goals.map((goal) => {
            const result = records
              ? showGoalResult(
                  language,
                  getGoalResult(goal, records).weight,
                  t,
                  units,
                )
              : null

            return (
              <Link
                className="flex items-center gap-3 py-3 row-wash outline-none select-none touch-callout-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset active:opacity-60"
                data-slot="previous-goal"
                key={goal.id}
                replace={replace}
                state={originState}
                to={`/goal/${goal.id}`}
              >
                <span className="grid min-w-0 flex-1 gap-1">
                  <span className="text-base font-medium tabular-nums">
                    {goalTargetSummary(language, goal, t, units)}
                  </span>
                  <span className="text-sm text-muted-foreground tabular-nums">
                    {goalPeriod(language, goal, t)}
                  </span>
                  {result ? (
                    <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <span className="text-sm text-muted-foreground tabular-nums">
                        {result.outcome.kind === null
                          ? t("goal.past.from", {
                              from: result.start,
                              unit: result.unit,
                            })
                          : t("goal.past.fromTo", {
                              from: result.start,
                              to: result.final,
                              unit: result.unit,
                            })}
                      </span>
                      <GoalOutcome outcome={result.outcome} />
                    </span>
                  ) : (
                    <Skeleton className="h-6 w-2/3" />
                  )}
                </span>
                <CaretRight
                  aria-hidden="true"
                  className="flex-none text-muted-foreground"
                  size={20}
                  weight="bold"
                />
              </Link>
            )
          })
        )}
      </Card>
    </section>
  )
}
