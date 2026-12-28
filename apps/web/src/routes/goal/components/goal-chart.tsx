import {
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react"

import {
  ChartGrid,
  DayDots,
  DayMark,
  LineChartLegend,
  WeeklyLine,
} from "@/components/chart-marks"
import { StatusPill } from "@/components/goal-status-pill"
import { LoadError } from "@/components/load-error"
import { Skeleton } from "@/components/skeleton"
import { Card } from "@/components/ui/card"
import { useChartMotion } from "@/hooks/use-chart-motion"
import { useElementWidth } from "@/hooks/use-element-width"
import { useHoldToInspect } from "@/hooks/use-hold-to-inspect"
import { useLanguage } from "@/hooks/use-language"
import { useLoadedFade } from "@/hooks/use-loaded-fade"
import { useTrends } from "@/hooks/use-measurements"
import { useUnits } from "@/hooks/use-units"
import { blendFrames, getChartFrame, getDaySpan } from "@/lib/chart-frame"
import {
  DENSE_POINTS,
  getNearestPoint,
  getPlot,
  MAX_WEEKLY_DOTS,
} from "@/lib/chart-plot"
import {
  formatDayMonth,
  formatDisplayDateFromIso,
  formatRowDate,
} from "@/lib/date-format"
import { formatLoadErrorMessage } from "@/lib/error-text"
import { GOAL_STATUS_LABEL_KEY, getStatusTone } from "@/lib/goal-tone"
import { formatFixed } from "@/lib/number-format"
import type { MetricPoint } from "@/lib/trend-metrics"
import { toDisplayValue } from "@/lib/units"
import { cn } from "@/lib/utils"
import { daysBetween } from "@domain/date"
import { WayLine } from "@/routes/goal/components/way-line"
import { WeightAmount } from "@/routes/goal/components/weight-amount"
import { useSettled } from "@/routes/goal/hooks/use-settled"
import { startReferenceLabel } from "@/routes/goal/lib/goal-preview"
import {
  BAND_BOTTOM_ID,
  BAND_TOP_ID,
  DRAFT_GOAL_ID,
  getGoalProjection,
  TODAY_KEY,
  type GoalDraft,
  type GoalProjection,
} from "@/routes/goal/lib/goal-projection"

/** The height of `h-goal-chart`. */
const HEIGHT = 320
const MARGIN = { bottom: 26, left: 36, right: 4, top: 22 }
const PAD = 8
const FALLBACK_WIDTH = 640
/** The least width that fits the start beside the current weight and the target, and a fourth date. */
const ROOMY_WIDTH = 460
/** How long the form rests before the chart follows it: a pace of "0.50" passes through "0.05", ten times as long. */
const SETTLE_MS = 350

/** Wide screens' goal summary: the weight so far and the way to the target, redrawn as the form changes. */
export function GoalChart({
  currentWeightKg,
  draft,
  today,
}: {
  /** Today's start reference: the 7-day average, or the latest weight. */
  currentWeightKg: number | null
  /** Memoized by the caller, so only a change in the form moves the chart. */
  draft: GoalDraft
  today: string
}) {
  const { language, t } = useLanguage()
  const units = useUnits()
  const query = useTrends()
  const hostRef = useRef<HTMLDivElement | null>(null)
  const width = useElementWidth(hostRef, FALLBACK_WIDTH)
  const loadedFade = useLoadedFade(query.isPending)
  const settled = useSettled(draft, SETTLE_MS)
  const records = query.data?.points
  const projection = useMemo(
    () =>
      getGoalProjection({
        currentWeightKg,
        draft: settled,
        records: records ?? [],
        today,
        units,
      }),
    [currentWeightKg, records, settled, today, units],
  )
  const { deadline, remainingKg, status, toleranceKg } = projection
  const show = (kg: number | null) =>
    kg === null
      ? "—"
      : formatFixed(language, toDisplayValue("weightKg", kg, units), 1)
  const statusLabel = status && GOAL_STATUS_LABEL_KEY[status]
  const isRoomy = width > ROOMY_WIDTH
  const hasStart =
    isRoomy && settled.type !== "maintain" && settled.startDate < today

  return (
    <Card aria-label={t("goal.preview.label")} className="py-4" role="group">
      <div className="flex items-start justify-between gap-4">
        {hasStart ? (
          <WeightAmount
            label={startReferenceLabel(language, settled.startDate, today, t)}
            unit={units.weight}
            value={show(settled.startWeightKg)}
          />
        ) : null}
        {hasStart &&
        settled.startWeightKg !== null &&
        currentWeightKg !== null ? (
          <WayLine kind="walked" />
        ) : null}
        <WeightAmount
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
        {settled.type !== "maintain" &&
        settled.goal !== null &&
        currentWeightKg !== null ? (
          <WayLine kind="left" />
        ) : null}
        <WeightAmount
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
          value={show(settled.goal?.targetWeightKg ?? null)}
        />
      </div>

      <div className="mt-3 h-goal-chart" ref={hostRef}>
        {query.isPending ? (
          <Skeleton className="size-full" />
        ) : records === undefined ? (
          <LoadError
            className="h-full content-center justify-center justify-items-center"
            message={formatLoadErrorMessage(language, query.error)}
            onRetry={() => query.refetch()}
          />
        ) : projection.axis === null ? (
          <p className="grid h-full place-items-center text-center text-base text-muted-foreground">
            {t("trends.notEnough")}
          </p>
        ) : (
          <GoalPlot
            axis={projection.axis}
            className={loadedFade}
            isRoomy={isRoomy}
            projection={projection}
            today={today}
            width={width}
          />
        )}
      </div>

      <LineChartLegend hasGoal={projection.goalLine.length > 0} />
    </Card>
  )
}

/** The plot itself, mounted with its data so the first one shows at rest. */
function GoalPlot({
  axis,
  className,
  isRoomy,
  projection,
  today,
  width,
}: {
  axis: NonNullable<GoalProjection["axis"]>
  className: string | undefined
  isRoomy: boolean
  projection: GoalProjection
  today: string
  width: number
}) {
  const { language, t } = useLanguage()
  const units = useUnits()
  const hostRef = useRef<HTMLDivElement | null>(null)
  const hold = useHoldToInspect(hostRef)
  const clipId = useId()
  const [pointedDate, setPointedDate] = useState<string | null>(null)
  const { deadline, end, goalLine, points, start, weeks } = projection
  const days = getDaySpan(start, end)
  const box = { height: HEIGHT, margin: MARGIN, pad: PAD, width }
  const plot = getPlot(box)
  const dayX = (date: string) => plot.x(daysBetween(start, date) / days.span)
  const grid = `${start}-${end}-${axis.min}-${axis.max}`
  const frame = useChartMotion(
    getChartFrame({
      axis,
      days,
      goalLine,
      points,
      series: units.weight,
      start,
      weeks,
    }),
    `${grid}-${JSON.stringify(goalLine)}`,
    blendFrames,
  )
  const todayMark = frame.line.find(({ key }) => key === TODAY_KEY)
  const todayX = todayMark ? plot.x(todayMark.x) : dayX(today)
  const lineOf = (id: string) => frame.goals.find((goal) => goal.id === id)
  const path = lineOf(DRAFT_GOAL_ID)
  // Not the last mark: past the deadline, the line goes on to today.
  const target = path?.marks.find(({ key }) => key === deadline)
  const bandTop = lineOf(BAND_TOP_ID)
  const bandBottom = lineOf(BAND_BOTTOM_ID)
  const baseline = HEIGHT - MARGIN.bottom
  // Resolved by date, so a day that leaves the chart is no longer pointed at.
  const pointed = points.find(({ date }) => date === pointedDate)
  const pointedY = pointed
    ? plot.y((pointed.value - axis.min) / (axis.max - axis.min))
    : 0

  function pointAt(event: ReactPointerEvent<SVGSVGElement>) {
    const { left } = event.currentTarget.getBoundingClientRect()
    const nearest = getNearestPoint<MetricPoint>(
      points,
      ({ date }) => dayX(date),
      event.clientX - left,
    )

    setPointedDate(nearest?.date ?? null)
  }

  return (
    <div
      className={cn("touch-pan-y select-none touch-callout-none", className)}
      ref={hostRef}
    >
      <svg
        aria-label={t("goal.chart.label", {
          end: formatDisplayDateFromIso(language, end),
          start: formatDisplayDateFromIso(language, start),
        })}
        className="block"
        data-testid="goal-chart"
        height={HEIGHT}
        onPointerCancel={hold.end}
        onPointerDown={(event) => {
          if (event.pointerType !== "mouse") {
            hold.start()
          }

          pointAt(event)
        }}
        // A lifted finger leaves the chart too, and its day stays readable.
        onPointerLeave={(event) => {
          if (event.pointerType === "mouse") {
            setPointedDate(null)
          }
        }}
        onPointerMove={pointAt}
        onPointerUp={hold.end}
        role="img"
        viewBox={`0 0 ${width} ${HEIGHT}`}
        width={width}
      >
        <clipPath id={clipId}>
          <rect
            height={baseline - MARGIN.top}
            width={width - MARGIN.left - MARGIN.right}
            x={MARGIN.left}
            y={MARGIN.top}
          />
        </clipPath>

        {/* Keyed so the new grid and labels fade in while the marks move. */}
        <g className="duration-200 animate-in fade-in-0" key={grid}>
          <ChartGrid
            axis={axis}
            box={box}
            dateCount={isRoomy ? 4 : 3}
            end={end}
            start={start}
          />
        </g>

        <line
          className="stroke-muted-foreground"
          strokeDasharray="2 4"
          x1={todayX}
          x2={todayX}
          y1={MARGIN.top}
          y2={baseline}
        />
        <text
          className="fill-muted-foreground text-xs"
          textAnchor={todayX > width - 40 ? "end" : "middle"}
          x={todayX}
          y={MARGIN.top - 8}
        >
          {t("calendar.today")}
        </text>

        <g clipPath={`url(#${clipId})`}>
          {bandTop && bandBottom ? (
            <polygon
              className="fill-goal"
              data-testid="goal-band"
              opacity={0.18 * bandTop.opacity}
              points={`${plot.toPolyline(bandTop.marks)} ${plot.toPolyline([...bandBottom.marks].reverse())}`}
            />
          ) : null}
          {path ? (
            <polyline
              className="stroke-goal"
              data-testid="goal-line"
              fill="none"
              opacity={path.opacity}
              points={plot.toPolyline(path.marks)}
              strokeDasharray="6 4"
              strokeWidth={2}
            />
          ) : null}
          <DayDots
            dots={frame.dots}
            isDense={points.length > DENSE_POINTS}
            plot={plot}
          />
          <WeeklyLine
            dots={
              weeks.length <= MAX_WEEKLY_DOTS
                ? frame.line.filter(({ key }) => key !== TODAY_KEY)
                : []
            }
            marks={frame.line}
            plot={plot}
          />
        </g>

        {todayMark ? (
          <circle
            className="fill-primary stroke-card"
            cx={todayX}
            cy={plot.y(todayMark.y)}
            data-testid="current-weight"
            r={7}
            strokeWidth={3}
          />
        ) : null}
        {target ? (
          <circle
            className="fill-card stroke-goal"
            cx={plot.x(target.x)}
            cy={plot.y(target.y)}
            data-testid="goal-target"
            r={6}
            strokeWidth={2.5}
          />
        ) : null}

        {pointed ? (
          <>
            <DayMark
              height={baseline}
              note={formatRowDate(language, pointed.date)}
              text={`${formatFixed(language, pointed.value, 1)} ${units.weight}`}
              textY={Math.min(
                baseline - 24,
                Math.max(MARGIN.top + 14, pointedY - 7),
              )}
              top={MARGIN.top}
              width={width}
              x={dayX(pointed.date)}
            />
            <circle
              className="fill-foreground stroke-card"
              cx={dayX(pointed.date)}
              cy={pointedY}
              r={4.5}
              strokeWidth={2}
            />
          </>
        ) : null}

        <rect
          fill="transparent"
          height={HEIGHT}
          width={width - MARGIN.left}
          x={MARGIN.left}
          y={0}
        />
      </svg>
    </div>
  )
}
