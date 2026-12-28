import { cn } from "@/lib/utils"

/** The height of a weight's `text-xl` line, which the way is centered on. */
const HEIGHT = 28

/** The way between two weights of the summary, in the strokes of the chart below: walked in full, still to go dashed with an arrow. */
export function WayLine({ kind }: { kind: "walked" | "left" }) {
  const isLeft = kind === "left"

  return (
    // Takes only the space the weights leave, and shows nothing where that is too short.
    <div className="@container -mx-4 min-w-4 flex-1 self-end">
      <div className="hidden px-4 @min-[48px]:block">
        <svg
          aria-hidden="true"
          className={cn(
            "block w-full overflow-visible",
            isLeft ? "stroke-goal" : "stroke-primary",
          )}
          data-testid={`way-${kind}`}
          fill="none"
          height={HEIGHT}
          strokeWidth={2}
        >
          <line
            strokeDasharray={isLeft ? "6 4" : undefined}
            x2="100%"
            y1={HEIGHT / 2}
            y2={HEIGHT / 2}
          />
          {isLeft ? (
            // Nested, since a path can't be placed by percentage.
            <svg className="overflow-visible" x="100%">
              <path
                d="M-5 9 0 14l-5 5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          ) : null}
        </svg>
      </div>
    </div>
  )
}
