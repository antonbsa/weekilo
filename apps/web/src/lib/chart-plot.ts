import type { ChartMark } from "@/lib/chart-frame"

/** Past this many days, the axis names months instead of days. */
export const LONG_RANGE_DAYS = 200
/** Past this many points, the daily dots shrink. */
export const DENSE_POINTS = 120
/** Past this many weeks, the weekly line has no dots. */
export const MAX_WEEKLY_DOTS = 20

/** The size of a chart and the room around its marks; `pad` keeps the marks at the edges from being cut. */
export type PlotBox = {
  height: number
  margin: { bottom: number; left: number; right: number; top: number }
  pad: number
  width: number
}

/** Turns fractions of the plot area, as in `ChartFrame`, into pixels of the chart. */
export type Plot = {
  toPolyline: (marks: ChartMark[]) => string
  x: (fraction: number) => number
  y: (fraction: number) => number
}

export function getPlot({ height, margin, pad, width }: PlotBox): Plot {
  const left = margin.left + pad
  const right = width - margin.right - pad
  const top = margin.top + pad
  const bottom = height - margin.bottom - pad
  const x = (fraction: number) => left + fraction * (right - left)
  const y = (fraction: number) => bottom - fraction * (bottom - top)

  return {
    toPolyline: (marks) =>
      marks.map((mark) => `${x(mark.x)},${y(mark.y)}`).join(" "),
    x,
    y,
  }
}

/** The point drawn closest to `pointerX`, null without points. */
export function getNearestPoint<Point>(
  points: readonly Point[],
  toX: (point: Point) => number,
  pointerX: number,
): Point | null {
  const distance = (point: Point) => Math.abs(toX(point) - pointerX)

  return points.reduce<Point | null>(
    (nearest, point) =>
      nearest === null || distance(point) < distance(nearest) ? point : nearest,
    null,
  )
}
