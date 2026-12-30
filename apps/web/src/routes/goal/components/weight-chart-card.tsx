import {
  useId,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react"

import {
  ChartGrid,
  DayDots,
  DayMark,
  LineChartLegend,
  WeeklyLine,
} from "@/components/chart-marks"
import { LoadError } from "@/components/load-error"
import { Skeleton } from "@/components/skeleton"
import { Card } from "@/components/ui/card"
import { useChartMotion } from "@/hooks/use-chart-motion"
import { useElementWidth } from "@/hooks/use-element-width"
import { useHoldToInspect } from "@/hooks/use-hold-to-inspect"
import { useIsWideScreen } from "@/hooks/use-is-wide-screen"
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
import { formatDisplayDateFromIso, formatRowDate } from "@/lib/date-format"
import { formatLoadErrorMessage } from "@/lib/error-text"
import { formatFixed } from "@/lib/number-format"
import type { MetricPoint } from "@/lib/trend-metrics"
import { cn } from "@/lib/utils"
import { daysBetween } from "@domain/date"
import {
  BAND_BOTTOM_ID,
  BAND_TOP_ID,
  TODAY_KEY,
  type GoalProjection,
} from "@/routes/goal/lib/goal-projection"

/** The heights of `h-goal-chart` and `h-chart`. */
const WIDE_HEIGHT = 320
const NARROW_HEIGHT = 240
const MARGIN = { bottom: 26, left: 36, right: 4, top: 22 }
const PAD = 8
const FALLBACK_WIDTH = 640
/** The least width that fits the start beside the current weight and the target, and a fourth date. */
const ROOMY_WIDTH = 460

/** The weight against a goal, drawn from a projection, with an optional summary over it. */
export function WeightChartCard({
  label,
  projection,
  summary,
  today,
}: {
  label: string
  /** Memoized by the caller, so only a change in what it draws moves the chart. */
  projection: GoalProjection
  /** `isRoomy` says whether the start fits beside the other weights. */
  summary?: (isRoomy: boolean) => ReactNode
  /** The day marked on the chart; null for a goal that ended. */
  today: string | null
}) {
  const { language, t } = useLanguage()
  const query = useTrends()
  const hostRef = useRef<HTMLDivElement | null>(null)
  const width = useElementWidth(hostRef, FALLBACK_WIDTH)
  const loadedFade = useLoadedFade(query.isPending)
  const isWide = useIsWideScreen()
  const isRoomy = width > ROOMY_WIDTH

  return (
    <Card aria-label={label} className="py-4" role="group">
      {summary ? <div className="mb-3">{summary(isRoomy)}</div> : null}

      <div className={isWide ? "h-goal-chart" : "h-chart"} ref={hostRef}>
        {query.isPending ? (
          <Skeleton className="size-full" />
        ) : query.data === undefined ? (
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
            height={isWide ? WIDE_HEIGHT : NARROW_HEIGHT}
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
  height,
  isRoomy,
  projection,
  today,
  width,
}: {
  axis: NonNullable<GoalProjection["axis"]>
  className: string | undefined
  height: number
  isRoomy: boolean
  projection: GoalProjection
  today: string | null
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
  const box = { height, margin: MARGIN, pad: PAD, width }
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
  const lastX = todayMark ? plot.x(todayMark.x) : dayX(today ?? end)
  const lineOf = (id: string) => frame.goals.find((goal) => goal.id === id)
  const bandTop = lineOf(BAND_TOP_ID)
  const bandBottom = lineOf(BAND_BOTTOM_ID)
  const path = frame.goals.find(
    (line) => line !== bandTop && line !== bandBottom,
  )
  // Not the last mark: past the deadline, the line goes on to the last day.
  const target = path?.marks.find(({ key }) => key === deadline)
  const baseline = height - MARGIN.bottom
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
        height={height}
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
        viewBox={`0 0 ${width} ${height}`}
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

        {today === null ? null : (
          <>
            <line
              className="stroke-muted-foreground"
              strokeDasharray="2 4"
              x1={lastX}
              x2={lastX}
              y1={MARGIN.top}
              y2={baseline}
            />
            <text
              className="fill-muted-foreground text-xs"
              textAnchor={lastX > width - 40 ? "end" : "middle"}
              x={lastX}
              y={MARGIN.top - 8}
            >
              {t("calendar.today")}
            </text>
          </>
        )}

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
            cx={lastX}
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
          height={height}
          width={width - MARGIN.left}
          x={MARGIN.left}
          y={0}
        />
      </svg>
    </div>
  )
}
