import { SecondaryTiles, WeightGoal } from "@/components/goal-progress"
import { SectionTitle } from "@/components/section-title"
import { Card } from "@/components/ui/card"
import { useLanguage } from "@/hooks/use-language"
import { useUnits } from "@/hooks/use-units"
import { formatDisplayDateFromIso } from "@/lib/date-format"
import { goalTargetSummary } from "@/lib/goal-summary"
import { buildOverview } from "@/lib/overview"
import { GoalAmount } from "@/routes/goal/components/goal-amount"
import { GoalFacts } from "@/routes/goal/components/goal-facts"
import { goalPaceFacts } from "@/routes/goal/lib/goal-labels"
import type { Goal } from "@contracts/goals"
import type { GoalRecord } from "@domain/goal"

/** The goal in force with today's values, as Home's overview computes them. */
export function ActiveGoal({
  goal,
  records,
  today,
}: {
  goal: Goal
  /** The records of the last 7 days. */
  records: readonly GoalRecord[]
  today: string
}) {
  const { language, t } = useLanguage()
  const units = useUnits()
  const { secondary, weight } = buildOverview(
    language,
    records,
    goal,
    today,
    units,
  )

  return (
    <Card asChild className="py-4">
      <section aria-labelledby="active-goal-title">
        <SectionTitle id="active-goal-title" inCard>
          {goalTargetSummary(language, goal, t, units)}
        </SectionTitle>
        <div className="mt-3 grid gap-4">
          <GoalAmount
            label={t("goal.average")}
            unit={units.weight}
            value={weight.average}
          />
          <WeightGoal row={weight} />
          <SecondaryTiles rows={secondary} />
          <div className="border-t border-border pt-4">
            <GoalFacts
              facts={[
                {
                  label: t("goal.start.label"),
                  value: formatDisplayDateFromIso(language, goal.startDate),
                },
                ...goalPaceFacts(language, goal, t, units),
              ]}
            />
          </div>
        </div>
      </section>
    </Card>
  )
}
