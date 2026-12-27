import { useState } from "react"

import { useLanguage } from "@/hooks/use-language"
import { formatLoadErrorMessage } from "@/lib/error-text"
import { useGoalHistory } from "@/hooks/use-goal"
import { useTrends } from "@/hooks/use-measurements"
import { useRefreshOnResume } from "@/hooks/use-refresh-on-resume"
import type { JointKey } from "@contracts/measurements"
import { isEventMetricKey } from "@domain/event-metrics"
import { ALL_JOINTS } from "@/lib/event-bars"
import {
  TREND_PERIODS,
  getRecordedJoints,
  hasUnitChoice,
  type TrendSelection,
  type TrendPeriod,
  type TrendUnit,
} from "@/lib/trend-metrics"
import {
  getTrendMetricChoice,
  getTrendPeriod,
  saveTrendMetricChoice,
  saveTrendPeriod,
} from "@/lib/trend-view"
import { Card } from "@/components/ui/card"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { LoadError } from "@/components/load-error"
import { useSessionUser } from "@/hooks/use-session-user"
import { useLoadedFade } from "@/hooks/use-loaded-fade"
import {
  enabledMeasurementFields,
  isMetricShown,
} from "@/lib/measurement-fields"
import { Skeleton } from "@/components/skeleton"
import { PageTitle } from "@/components/page-title"
import { ChoiceControl } from "@/components/choice-control"
import { UnitToggle } from "@/components/unit-toggle"
import { EventTrend } from "@/routes/trends/components/event-trend"
import { LineTrend } from "@/routes/trends/components/line-trend"
import { getTrendsState } from "@/routes/trends/lib/trends-state"
import { TrendMetricSheet } from "@/routes/trends/components/trend-metric-sheet"

export function TrendsScreen() {
  const { language, t } = useLanguage()
  const [selected, setSelection] = useState(getTrendMetricChoice)
  const [selectedJoint, setJoint] = useState<JointKey | typeof ALL_JOINTS>(
    ALL_JOINTS,
  )
  const enabledFields = enabledMeasurementFields(useSessionUser().data)
  const query = useTrends()
  // The line is secondary to the data: while loading or after a failure the chart shows without it
  const goalQuery = useGoalHistory()
  const points = query.data?.points
  const recordedJoints = getRecordedJoints(points)
  // A metric hidden after it was picked falls back to weight.
  const selection = isMetricShown(enabledFields, selected)
    ? selected
    : "weightKg"
  // A joint whose records are gone falls back to all of them.
  const joint =
    selectedJoint !== ALL_JOINTS && recordedJoints.includes(selectedJoint)
      ? selectedJoint
      : ALL_JOINTS
  const [unit, setUnit] = useState<TrendUnit>("%")
  const [period, setPeriod] = useState(() => getTrendPeriod("30"))

  function chooseMetric(next: TrendSelection) {
    setSelection(next)
    saveTrendMetricChoice(next)
  }

  function choosePeriod(next: TrendPeriod) {
    setPeriod(next)
    saveTrendPeriod(next)
  }

  useRefreshOnResume(() => {
    query.refetch()
    goalQuery.refetch()
  })

  const state = getTrendsState({
    hasPoints: points !== undefined,
    isError: query.isError,
  })
  const loadedFade = useLoadedFade(state === "loading")

  function renderBody() {
    switch (state) {
      case "loading":
        return (
          <section
            aria-busy
            aria-label={t("trends.card.trend")}
            className="flex min-h-trend flex-col gap-3"
          >
            <Card className="py-4">
              <Skeleton className="mb-1 h-4 w-1/3" />
              <Skeleton className="h-8 w-1/2" />
            </Card>
            <Card className="flex flex-1 flex-col py-4">
              <Skeleton className="min-h-chart flex-1" />
            </Card>
          </section>
        )
      case "error":
        return (
          <Card
            aria-label={t("trends.card.trend")}
            asChild
            className="min-h-trend py-4"
          >
            <section>
              <LoadError
                message={formatLoadErrorMessage(language, query.error)}
                onRetry={() => query.refetch()}
              />
            </section>
          </Card>
        )
      case "ready":
        return isEventMetricKey(selection) ? (
          <EventTrend
            joint={joint}
            loadedFade={loadedFade}
            metricKey={selection}
            period={period}
            points={points ?? []}
          />
        ) : (
          <LineTrend
            goals={goalQuery.data ?? []}
            loadedFade={loadedFade}
            metricKey={selection}
            period={period}
            points={points ?? []}
            unit={unit}
          />
        )
    }
  }

  return (
    <>
      <PageTitle>{t("trends.title")}</PageTitle>

      <div className="grid gap-3">
        <TrendMetricSheet
          enabledFields={enabledFields}
          onSelect={chooseMetric}
          points={points}
          selection={selection}
          unit={unit}
        />

        {selection === "jointPain" && recordedJoints.length > 0 ? (
          <Select
            onValueChange={(value) =>
              setJoint(
                recordedJoints.find((item) => item === value) ?? ALL_JOINTS,
              )
            }
            value={joint}
          >
            <SelectTrigger aria-label={t("trends.joint")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_JOINTS}>
                {t("trends.allJoints")}
              </SelectItem>
              {recordedJoints.map((item) => (
                <SelectItem key={item} value={item}>
                  {t(`joint.${item}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}

        {hasUnitChoice(selection) ? (
          <UnitToggle onChange={setUnit} unit={unit} />
        ) : null}

        <ChoiceControl
          label={t("trends.period")}
          onChange={choosePeriod}
          options={TREND_PERIODS.map((item) => ({
            label: t(item.labelKey),
            value: item.value,
          }))}
          value={period}
        />

        {renderBody()}
      </div>
    </>
  )
}
