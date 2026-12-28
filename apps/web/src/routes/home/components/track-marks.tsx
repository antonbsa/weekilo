import { addDays } from "@domain/date"
import { getWeekRange } from "@domain/week-range"
import { dayStart, type TimeAxis } from "@/routes/home/lib/time-axis"
import { plotX } from "@/routes/home/lib/track-geometry"

/** Shades for the current week and the one before it, the two the week's numbers compare. */
export function WeekBands({
  axis,
  height,
  width,
}: {
  axis: TimeAxis
  height: number
  width: number
}) {
  const { weekStartDate } = getWeekRange(axis.today)

  return [
    { opacity: 0.05, start: addDays(weekStartDate, -7) },
    { opacity: 0.12, start: weekStartDate },
  ].map(({ opacity, start }) => {
    const left = plotX(width, Math.max(0, dayStart(axis, start)))
    const right = plotX(width, dayStart(axis, addDays(start, 7)))

    return right > left ? (
      <rect
        className="fill-primary"
        data-testid="week-band"
        height={height}
        key={start}
        opacity={opacity}
        width={right - left}
        x={left}
        y={0}
      />
    ) : null
  })
}
