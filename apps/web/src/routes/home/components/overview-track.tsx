import { toneFillClass } from "@/components/tone-class"
import type { GoalTone } from "@/lib/goal-tone"
import { cn } from "@/lib/utils"
import type { OverviewRow, OverviewTrack } from "@/routes/home/lib/overview"

export type Status = NonNullable<OverviewRow["status"]>

/** Position and size follow a new average at the pace of the water glass. */
const moveClass = "transition-all duration-450 ease-out"

const percent = (fraction: number) => `${fraction * 100}%`

/** The pace window: a glass box over the bar, drawn between the fill and the dot. */
function PaceWindow({ left, width }: { left: number; width: number }) {
  return (
    <div
      className={cn(
        "absolute -inset-y-1 rounded-sm bg-foreground/15",
        moveClass,
      )}
      data-slot="overview-window"
      style={{ left: percent(left), width: percent(width) }}
    />
  )
}

/** The average's dot, ringed in the card's color so it stays readable over the fill and the window. */
function Dot({
  position,
  size,
  tone,
}: {
  position: number
  size: "large" | "small"
  tone: GoalTone
}) {
  return (
    <div
      className={cn(
        "absolute top-1/2 -translate-1/2 rounded-full border-2 border-card",
        moveClass,
        size === "large" ? "size-4" : "size-3",
        toneFillClass[tone],
      )}
      data-slot="overview-position"
      style={{ left: percent(position) }}
    />
  )
}

/** Weight's bar: fill up to the average (or the Maintain band), the pace window and the dot. */
export function TrackBar({
  tone,
  track,
}: {
  tone: GoalTone
  track: OverviewTrack
}) {
  return (
    <div aria-hidden className="relative h-2 rounded-full bg-muted">
      <div
        className={cn(
          "absolute inset-y-0 rounded-full",
          moveClass,
          track.kind === "band" && "opacity-40",
          toneFillClass[tone],
        )}
        style={
          track.kind === "band"
            ? {
                left: percent(track.start),
                width: percent(track.end - track.start),
              }
            : { left: 0, width: percent(track.position) }
        }
      />
      {track.kind === "path" && track.window ? (
        <PaceWindow left={track.window.left} width={track.window.width} />
      ) : null}
      <Dot position={track.position} size="large" tone={tone} />
    </div>
  )
}

/** A pace-only gauge: the window is always the middle third, behind to its left and ahead to its right. */
export function PaceGauge({
  position,
  tone,
}: {
  position: number
  tone: GoalTone
}) {
  return (
    <div aria-hidden className="relative h-1 w-full rounded-full bg-muted">
      <PaceWindow left={1 / 3} width={1 / 3} />
      <Dot position={position} size="small" tone={tone} />
    </div>
  )
}

/** A secondary's way from its start value to its target, once there is no pace to show. */
export function ProgressBar({
  position,
  tone,
}: {
  position: number
  tone: GoalTone
}) {
  return (
    <span
      aria-hidden
      className="block h-1 w-full overflow-hidden rounded-full bg-muted"
      data-slot="overview-progress"
    >
      <span
        className={cn(
          "block h-full rounded-full",
          moveClass,
          toneFillClass[tone],
        )}
        style={{ width: percent(position) }}
      />
    </span>
  )
}

/** A start or target end label of a path track. */
export function TrackEnds({ from, to }: { from: string; to: string }) {
  return (
    <div
      aria-hidden
      className="flex justify-between gap-3 text-xs text-muted-foreground tabular-nums"
    >
      <span>{from}</span>
      <span>{to}</span>
    </div>
  )
}
