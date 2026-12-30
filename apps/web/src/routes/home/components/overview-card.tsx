import { useLanguage } from "@/hooks/use-language"
import { CaretRight } from "@phosphor-icons/react/dist/csr/CaretRight"
import { Link } from "react-router"

import { Card } from "@/components/ui/card"
import { linkClass } from "@/components/shell/auth-shell"
import { cn } from "@/lib/utils"
import { formatLoadErrorMessage } from "@/lib/error-text"
import { Button } from "@/components/busy-button"
import { LoadError } from "@/components/load-error"
import { Skeleton } from "@/components/skeleton"
import { useGoal } from "@/hooks/use-goal"
import { useRefreshOnResume } from "@/hooks/use-refresh-on-resume"
import { useSevenDayRecords } from "@/hooks/use-measurements"
import { useTabNavigate } from "@/hooks/use-tab-navigate"
import { useLoadedFade } from "@/hooks/use-loaded-fade"
import { useUnits } from "@/hooks/use-units"
import { SecondaryTiles, WeightGoal } from "@/components/goal-progress"
import { buildOverview, OVERVIEW_MISSING } from "@/lib/overview"
import { OverviewLegendDialog } from "@/routes/home/components/overview-legend"
import { SectionTitle } from "@/components/section-title"

/** `average` null while loading. */
function WeightHero({
  average,
  unit,
}: {
  average: string | null
  unit: string
}) {
  return (
    <div className="mt-2 mb-3 flex h-control items-baseline">
      {average === null ? (
        <Skeleton className="h-control w-1/3" />
      ) : (
        <>
          <span
            className="text-5xl font-semibold tracking-tight tabular-nums"
            data-slot="overview-weight"
          >
            {average}
          </span>
          {average === OVERVIEW_MISSING ? null : (
            <span className="ml-1 text-base font-medium text-muted-foreground">
              {unit}
            </span>
          )}
        </>
      )}
    </div>
  )
}

export function OverviewCard({ today }: { today: string }) {
  const { language, t } = useLanguage()
  const units = useUnits()
  const records = useSevenDayRecords(today)
  const goal = useGoal()
  const { openPage, originState, replace } = useTabNavigate()

  function reload() {
    records.refetch()
    goal.refetch()
  }

  useRefreshOnResume(reload)

  const failed =
    (records.data === undefined && records.isError) ||
    (goal.data === undefined && goal.isError)
  const failure = failed ? (records.error ?? goal.error) : null
  const loading =
    !failed && (records.data === undefined || goal.data === undefined)
  const loadedFade = useLoadedFade(loading)
  const overview =
    records.data && goal.data
      ? buildOverview(language, records.data, goal.data.goal, today, units)
      : null

  return (
    <Card
      aria-busy={loading}
      aria-label={t("overview.title")}
      asChild
      className={cn("relative isolate py-4", loadedFade)}
    >
      <section>
        <div className="flex items-center justify-between">
          <SectionTitle inCard>
            {overview && overview.weight.target !== null ? (
              // Its `after:` layer covers the card, so a tap anywhere but the info button opens the goal.
              // eslint-disable-next-line no-restricted-syntax -- the card's title is itself the button, at its own text size
              <button
                className="inline-flex items-center outline-none after:absolute after:inset-0 after:z-10 after:rounded-xl after:transition-colors hover:after:bg-foreground/3 focus-visible:after:ring-3 focus-visible:after:ring-ring/50 active:after:bg-foreground/6"
                onClick={() => openPage("/goal")}
                type="button"
              >
                {t("overview.title")}
                <span className="sr-only">, {t("overview.openGoal")}</span>
                <CaretRight aria-hidden="true" size={14} weight="bold" />
              </button>
            ) : (
              t("overview.title")
            )}
          </SectionTitle>
          {overview?.weight.slack && !overview.emptyAccount ? (
            <OverviewLegendDialog
              deadlinePassed={overview.deadlinePassed}
              hasSecondary={overview.secondary.length > 0}
              legend={overview.legend}
              rows={[overview.weight, ...overview.secondary]}
            />
          ) : null}
        </div>
        <WeightHero
          average={
            overview
              ? overview.weight.average
              : failed
                ? OVERVIEW_MISSING
                : null
          }
          unit={units.weight}
        />
        {failed ? (
          <LoadError
            className="border-t border-border pt-3"
            message={formatLoadErrorMessage(language, failure)}
            onRetry={reload}
          />
        ) : overview === null ? (
          <div className="flex h-tap items-center border-t border-border">
            <Skeleton className="h-4 w-1/3" />
          </div>
        ) : overview.emptyAccount ? (
          <div className="grid gap-4 border-t border-border pt-3">
            <p className="text-base text-muted-foreground">
              {t("overview.empty")}
            </p>
            <Button
              className="relative z-10 w-full"
              onClick={() => openPage(`/entry?date=${today}`)}
              type="button"
            >
              {t("common.logToday")}
            </Button>
          </div>
        ) : overview.weight.target === null ? (
          <div className="flex h-tap items-center border-t border-border">
            <Link
              className={cn(linkClass, "flex min-h-tap items-center text-sm")}
              replace={replace}
              state={originState}
              to="/goal/new"
            >
              {t("overview.setGoal")}
            </Link>
          </div>
        ) : (
          <div className="grid gap-4 border-t border-border pt-3">
            <WeightGoal row={overview.weight} />
            <SecondaryTiles rows={overview.secondary} />
          </div>
        )}
      </section>
    </Card>
  )
}
