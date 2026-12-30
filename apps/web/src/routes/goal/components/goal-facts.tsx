import type { GoalFact } from "@/routes/goal/lib/goal-labels"

/** What a goal is made of, a name and its value per line. */
export function GoalFacts({ facts }: { facts: GoalFact[] }) {
  return (
    <dl className="grid gap-2 text-sm">
      {facts.map(({ label, value }) => (
        <div className="flex justify-between gap-3" key={label}>
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="text-right tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  )
}
