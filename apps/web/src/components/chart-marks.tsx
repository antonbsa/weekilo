import type { ReactNode } from "react"

import { useLanguage } from "@/hooks/use-language"
import type { ChartMark } from "@/lib/chart-frame"
import {
  getPlot,
  LONG_RANGE_DAYS,
  type Plot,
  type PlotBox,
} from "@/lib/chart-plot"
import { formatAxisDate } from "@/lib/date-format"
import { formatFixed } from "@/lib/number-format"
import { addDays, daysBetween } from "@domain/date"

/** The value lines with their labels on the left, and up to `dateCount` dates along the bottom. */
export function ChartGrid({
  axis,
  box,
  dateCount,
  end,
  start,
}: {
  axis: { max: number; min: number; step: number; ticks: number[] }
  box: PlotBox
  dateCount: number
  end: string
  start: string
}) {
  const { language } = useLanguage()
  const plot = getPlot(box)
  const { height, margin, width } = box
  const days = daysBetween(start, end)
  const span = Math.max(1, days)
  // A range with fewer days than dates would name some of them twice
  const offsets = new Set(
    Array.from({ length: dateCount }, (_, index) =>
      Math.round((days * index) / (dateCount - 1)),
    ),
  )

  return (
    <>
      {axis.ticks.map((tick) => {
        const y = plot.y((tick - axis.min) / (axis.max - axis.min))

        return (
          <g key={tick}>
            <line
              className="stroke-border"
              x1={margin.left}
              x2={width - margin.right}
              y1={y}
              y2={y}
            />
            <text
              className="fill-muted-foreground text-xs tabular-nums"
              textAnchor="end"
              x={margin.left - 6}
              y={y + 4}
            >
              {formatFixed(language, tick, axis.step < 1 ? 1 : 0)}
            </text>
          </g>
        )
      })}

      {Array.from(offsets, (offset, index) => (
        <text
          className="fill-muted-foreground text-xs tabular-nums"
          key={index}
          textAnchor={
            offset === 0 ? "start" : offset === days ? "end" : "middle"
          }
          x={plot.x(offset / span)}
          y={height - 6}
        >
          {formatAxisDate(
            language,
            addDays(start, offset),
            span > LONG_RANGE_DAYS,
          )}
        </text>
      ))}
    </>
  )
}

/** The recorded days, outlined while they wait to sync. */
export function DayDots({
  dots,
  isDense,
  plot,
}: {
  dots: ChartMark[]
  isDense: boolean
  plot: Plot
}) {
  return dots.map((dot) => (
    <circle
      cx={plot.x(dot.x)}
      cy={plot.y(dot.y)}
      className={
        dot.pending
          ? "fill-transparent stroke-muted-foreground"
          : "fill-muted-foreground"
      }
      data-pending={dot.pending ? "" : undefined}
      key={dot.key}
      opacity={0.75 * dot.opacity}
      r={isDense ? 1.6 : 2.6}
      strokeWidth={dot.pending ? 1.5 : undefined}
    />
  ))
}

/** The weekly averages: the line through `marks`, and a dot on each of `dots`. */
export function WeeklyLine({
  dots,
  marks,
  plot,
}: {
  dots: ChartMark[]
  marks: ChartMark[]
  plot: Plot
}) {
  return (
    <>
      <polyline
        className="stroke-primary"
        data-testid="weekly-line"
        fill="none"
        points={plot.toPolyline(marks)}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2.5}
      />
      {dots.map((week) => (
        <circle
          cx={plot.x(week.x)}
          cy={plot.y(week.y)}
          className="fill-primary stroke-card"
          key={week.key}
          opacity={week.opacity}
          r={3.8}
          strokeWidth={2}
        />
      ))}
    </>
  )
}

/** What the marks of a line chart mean, as `DayDots`, `WeeklyLine` and the goal line draw them. */
export function LineChartLegend({ hasGoal }: { hasGoal: boolean }) {
  const { t } = useLanguage()

  return (
    <div className="mt-2 flex items-center gap-4 text-xs text-muted-foreground">
      <span>
        <i className="mr-2 inline-block size-2 rounded-full bg-muted-foreground align-middle" />
        {t("trends.legend.day")}
      </span>
      <span>
        <i className="mr-2 inline-block h-1 w-4 rounded-sm bg-primary align-middle" />
        {t("trends.legend.weekly")}
      </span>
      {hasGoal ? (
        <span>
          <i className="mr-2 inline-block w-4 border-t-2 border-dashed border-goal align-middle" />
          {t("trends.legend.goal")}
        </span>
      ) : null}
    </div>
  )
}

/** Text over a chart, with a halo that keeps it readable across lines and bars. */
export function HaloText({
  children,
  className,
  textAnchor,
  x,
  y,
}: {
  children: ReactNode
  className: string
  textAnchor: "end" | "start"
  x: number
  y: number
}) {
  return (
    <text
      className={className}
      paintOrder="stroke"
      strokeLinejoin="round"
      strokeWidth={4}
      textAnchor={textAnchor}
      x={x}
      y={y}
    >
      {children}
    </text>
  )
}

const LABEL_GAP = 9

/** The line of the day pointed at and what the metric says on it, on the side with more room. */
export function DayMark({
  height,
  note,
  text,
  textY,
  top = 0,
  width,
  x,
}: {
  height: number
  note?: string | null
  text: string
  textY: number
  top?: number
  width: number
  x: number
}) {
  const isLeftward = x > width / 2
  const textX = x + (isLeftward ? -LABEL_GAP : LABEL_GAP)
  const textAnchor = isLeftward ? "end" : "start"

  return (
    <>
      <line
        className="stroke-foreground"
        data-testid="day-mark"
        opacity={0.45}
        x1={x}
        x2={x}
        y1={top}
        y2={height}
      />
      <HaloText
        className="fill-foreground stroke-card text-sm font-bold tabular-nums"
        textAnchor={textAnchor}
        x={textX}
        y={textY}
      >
        {text}
      </HaloText>
      {note ? (
        <HaloText
          className="fill-muted-foreground stroke-card text-xs font-medium tabular-nums"
          textAnchor={textAnchor}
          x={textX}
          y={textY + 16}
        >
          {note}
        </HaloText>
      ) : null}
    </>
  )
}
