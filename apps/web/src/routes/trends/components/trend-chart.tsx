import {
  useId,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react"

import {
  ChartGrid,
  DayDots,
  LineChartLegend,
  WeeklyLine,
} from "@/components/chart-marks"
import { useHoldToInspect } from "@/hooks/use-hold-to-inspect"
import { useLanguage } from "@/hooks/use-language"
import { formatRowDate } from "@/lib/date-format"
import { daysBetween } from "@domain/date"
import { getWeekRange } from "@domain/week-range"
import type { GoalLineSegment } from "@/lib/goal-line"
import { formatFixed } from "@/lib/number-format"
import { useElementWidth } from "@/hooks/use-element-width"
import { useChartMotion } from "@/hooks/use-chart-motion"
import { blendFrames, getChartFrame, getDaySpan } from "@/lib/chart-frame"
import {
  DENSE_POINTS,
  getNearestPoint,
  getPlot,
  MAX_WEEKLY_DOTS,
} from "@/lib/chart-plot"
import {
  formatPeriodAverage,
  getYAxis,
  type MetricPoint,
  type TrendMetric,
  type WeeklyAverage,
} from "@/lib/trend-metrics"

const HEIGHT = 240
const MARGIN = { bottom: 26, left: 40, right: 8, top: 10 }
const PAD = 6
const FALLBACK_WIDTH = 326

type TrendChartProps = {
  average: number | null
  end: string
  goalLine: GoalLineSegment[]
  metric: TrendMetric
  points: MetricPoint[]
  /** Names the metric and unit, so the chart knows a new one from a new period. */
  series: string
  start: string
  weeks: WeeklyAverage[]
}

/** Hand-drawn SVG line chart: muted daily dots, accent weekly-average line, a dashed goal line under them, and a marker that snaps to the nearest day. A new metric, unit or window moves the marks to their new places. */
export function TrendChart({
  average,
  end,
  goalLine,
  metric,
  points,
  series,
  start,
  weeks,
}: TrendChartProps) {
  const { language, t } = useLanguage()
  const hostRef = useRef<HTMLDivElement | null>(null)
  const width = useElementWidth(hostRef, FALLBACK_WIDTH)
  const [selection, setSelection] = useState<{
    date: string
    view: string
  } | null>(null)
  const clipId = useId()
  const view = `${series}-${start}-${end}`
  const hold = useHoldToInspect(hostRef)
  const { decimals, unit } = metric

  // The goal line widens the axis, so a target away from the data stays in view
  const axis = getYAxis([
    ...points.map((point) => point.value),
    ...goalLine.flatMap((segment) =>
      segment.points.map((point) => point.value),
    ),
  ])
  const span = Math.max(1, daysBetween(start, end))
  const box = { height: HEIGHT, margin: MARGIN, pad: PAD, width }
  const plot = getPlot(box)
  const y = (value: number) =>
    plot.y((value - axis.min) / (axis.max - axis.min))
  const pointX = (point: MetricPoint) =>
    plot.x(daysBetween(start, point.date) / span)
  const frame = useChartMotion(
    getChartFrame({
      axis,
      days: getDaySpan(start, end),
      goalLine,
      points,
      series,
      start,
      weeks,
    }),
    view,
    blendFrames,
  )
  // Resolved by date so a refetch never leaves a stale point selected; a new view starts with none.
  const selected =
    selection?.view === view
      ? (points.find((point) => point.date === selection.date) ?? null)
      : null
  const selectedWeek = selected
    ? weeks.find(
        (week) =>
          week.weekStartDate === getWeekRange(selected.date).weekStartDate,
      )
    : undefined

  function select(event: ReactPointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const pointerX = (event.clientX - rect.left) * (width / rect.width)
    const nearest = getNearestPoint(points, pointX, pointerX)

    setSelection(nearest && { date: nearest.date, view })
  }

  return (
    <>
      <div
        aria-live="off"
        className="mb-2 min-h-6 text-sm text-muted-foreground"
        data-testid="trend-readout"
      >
        {selected ? (
          <>
            <b className="font-semibold text-foreground">
              {formatRowDate(language, selected.date)}
            </b>{" "}
            ·{" "}
            <span className="tabular-nums">
              {formatFixed(language, selected.value, decimals)} {unit}
            </span>
            {selectedWeek ? (
              <>
                {" "}
                · {t("trends.chart.weekAverage")}{" "}
                <span className="tabular-nums">
                  {formatFixed(language, selectedWeek.average, decimals)}
                </span>
              </>
            ) : null}
          </>
        ) : (
          t("trends.chart.hint")
        )}
      </div>

      <div
        className="relative h-chart animate-in touch-pan-y duration-200 select-none fade-in-0 touch-callout-none"
        ref={hostRef}
      >
        <svg
          className="block h-chart w-full select-none touch-callout-none"
          aria-label={t("trends.chart.label", {
            metric: metric.label(t),
            unit,
            value: formatPeriodAverage(language, average, decimals),
          })}
          data-testid="trend-chart"
          height={HEIGHT}
          onPointerCancel={hold.end}
          onPointerDown={(event) => {
            hold.start()
            select(event)
          }}
          onPointerMove={select}
          onPointerUp={hold.end}
          role="img"
          viewBox={`0 0 ${width} ${HEIGHT}`}
          width={width}
        >
          <clipPath id={clipId}>
            <rect
              height={HEIGHT - MARGIN.top - MARGIN.bottom}
              width={width - MARGIN.left - MARGIN.right}
              x={MARGIN.left}
              y={MARGIN.top}
            />
          </clipPath>

          {/* Keyed so the new grid and labels fade in while the marks move. */}
          <g className="duration-200 animate-in fade-in-0" key={view}>
            <ChartGrid
              axis={axis}
              box={box}
              dateCount={4}
              end={end}
              start={start}
            />
          </g>

          <g clipPath={`url(#${clipId})`}>
            {frame.goals.map((goal) => (
              <polyline
                className="stroke-goal"
                data-testid="goal-line"
                fill="none"
                key={goal.id}
                opacity={goal.opacity}
                points={plot.toPolyline(goal.marks)}
                strokeDasharray="6 4"
                strokeWidth={1.5}
              />
            ))}

            <DayDots
              dots={frame.dots}
              isDense={points.length > DENSE_POINTS}
              plot={plot}
            />
            <WeeklyLine
              dots={weeks.length <= MAX_WEEKLY_DOTS ? frame.line : []}
              marks={frame.line}
              plot={plot}
            />
          </g>

          {selected ? (
            <>
              <line
                data-testid="trend-marker"
                className="stroke-muted-foreground"
                strokeWidth={1}
                x1={pointX(selected)}
                x2={pointX(selected)}
                y1={MARGIN.top}
                y2={HEIGHT - MARGIN.bottom}
              />
              <circle
                cx={pointX(selected)}
                cy={y(selected.value)}
                className="fill-card stroke-primary"
                r={5}
                strokeWidth={2.5}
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

      <LineChartLegend hasGoal={goalLine.length > 0} />
    </>
  )
}
