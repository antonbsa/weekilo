import { useMemo } from "react"

import { OriginBackLink } from "@/components/back-link"
import { Button } from "@/components/busy-button"
import { LoadError } from "@/components/load-error"
import { PageTitle } from "@/components/page-title"
import { SectionTitle } from "@/components/section-title"
import { Skeleton } from "@/components/skeleton"
import { Card } from "@/components/ui/card"
import { useGoal, useGoalHistory } from "@/hooks/use-goal"
import { useIsWideScreen } from "@/hooks/use-is-wide-screen"
import { useLanguage } from "@/hooks/use-language"
import { useSevenDayRecords, useTrends } from "@/hooks/use-measurements"
import { useOnlineStatus } from "@/hooks/use-online-status"
import { useRefreshOnResume } from "@/hooks/use-refresh-on-resume"
import { useTabNavigate } from "@/hooks/use-tab-navigate"
import { getTodayIsoDate } from "@/lib/date-format"
import { formatLoadErrorMessage } from "@/lib/error-text"
import { ActiveGoal } from "@/routes/goal/components/active-goal"
import { GoalActions } from "@/routes/goal/components/goal-actions"
import { GoalChart } from "@/routes/goal/components/goal-chart"
import { GoalColumns } from "@/routes/goal/components/goal-columns"
import { PreviousGoals } from "@/routes/goal/components/previous-goals"
import { draftOfGoal } from "@/routes/goal/lib/goal-projection"
import type { Goal } from "@contracts/goals"
import { sevenDayAverage } from "@domain/goal"

/** The goal in force with today's values, what can be done with it, and the goals before it (ADR 0087). */
export function GoalScreen() {
  const { language, t } = useLanguage()
  const today = getTodayIsoDate()
  const goalQuery = useGoal()
  const records = useSevenDayRecords(today)
  const history = useGoalHistory()
  const trends = useTrends()

  function reload() {
    goalQuery.refetch()
    records.refetch()
  }

  useRefreshOnResume(() => {
    reload()
    history.refetch()
    trends.refetch()
  })

  const goal = goalQuery.data?.goal
  const error =
    (goalQuery.data === undefined && goalQuery.error) ||
    (goal && records.data === undefined && records.error)

  return (
    <>
      <OriginBackLink fallback="/settings" />
      <PageTitle>{t("settings.goal.section")}</PageTitle>
      {error ? (
        <>
          <Card className="py-4">
            <LoadError
              message={formatLoadErrorMessage(language, error)}
              onRetry={reload}
            />
          </Card>
          <PreviousGoals />
        </>
      ) : goalQuery.data === undefined || (goal && !records.data) ? (
        <Card aria-busy="true" className="grid gap-4 py-4">
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-control w-1/2" />
          <Skeleton className="h-control" />
        </Card>
      ) : goal && records.data ? (
        <ActiveGoalColumns
          currentWeightKg={
            sevenDayAverage(records.data, today).weightKg ??
            goalQuery.data.startReference.weightKg
          }
          goal={goal}
          records={records.data}
          today={today}
        />
      ) : (
        <>
          <SetGoal />
          <PreviousGoals />
        </>
      )}
    </>
  )
}

function SetGoal() {
  const { t } = useLanguage()
  const online = useOnlineStatus()
  const { openPage } = useTabNavigate()

  return (
    <Button
      className="w-full"
      disabled={!online}
      onClick={() => openPage("/goal/new")}
      type="button"
    >
      {t("settings.goal.set")}
    </Button>
  )
}

function ActiveGoalColumns({
  currentWeightKg,
  goal,
  records,
  today,
}: {
  currentWeightKg: number | null
  goal: Goal
  records: Parameters<typeof ActiveGoal>[0]["records"]
  today: string
}) {
  const { t } = useLanguage()
  const isWide = useIsWideScreen()
  const draft = useMemo(() => draftOfGoal(goal), [goal])

  return (
    <GoalColumns
      chart={
        <>
          {isWide ? null : (
            <SectionTitle>{t("settings.fields.field.weightKg")}</SectionTitle>
          )}
          <GoalChart
            currentWeightKg={currentWeightKg}
            draft={draft}
            // On a phone the card above it says the same.
            hasSummary={isWide}
            label={t("goal.preview.label")}
            today={today}
          />
        </>
      }
      lead={<ActiveGoal goal={goal} records={records} today={today} />}
    >
      <GoalActions />
      <PreviousGoals />
    </GoalColumns>
  )
}
