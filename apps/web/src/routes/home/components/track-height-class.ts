import type { TrackKind, TrackMode } from "@/routes/home/lib/track-geometry"

/** A row's height, the same while it loads. */
export const trackHeightClass: Record<TrackKind, Record<TrackMode, string>> = {
  average: {
    dim: "h-control",
    open: "h-track-open",
    row: "h-track-average",
  },
  event: { dim: "h-control", open: "h-track-open", row: "h-track" },
}

/** The name keeps its place at the top while the row loads, grows or shrinks; centering it would make it jump with the height. */
export const trackNameTopClass: Record<TrackMode, string> = {
  dim: "pt-track-name",
  open: "pt-3",
  row: "pt-3",
}
