import { useEffect, useRef, useState } from "react"

import { CaretDown } from "@phosphor-icons/react/dist/csr/CaretDown"
import { CaretRight } from "@phosphor-icons/react/dist/csr/CaretRight"
import { Check } from "@phosphor-icons/react/dist/csr/Check"
import { ClockCountdown } from "@phosphor-icons/react/dist/csr/ClockCountdown"
import { CloudArrowUp } from "@phosphor-icons/react/dist/csr/CloudArrowUp"
import { Drop } from "@phosphor-icons/react/dist/csr/Drop"
import { Plus } from "@phosphor-icons/react/dist/csr/Plus"

import { Button } from "@/components/busy-button"
import { Skeleton } from "@/components/skeleton"
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { OptionRow } from "@/components/ui/option-row"
import { toneTextClass } from "@/components/tone-class"
import { useLanguage } from "@/hooks/use-language"
import { useRefreshOnResume } from "@/hooks/use-refresh-on-resume"
import { useSessionUser } from "@/hooks/use-session-user"
import { useToast } from "@/hooks/use-toast"
import {
  useDeleteWaterLog,
  useLogWater,
  useShownWaterToday,
  useWaterContainers,
} from "@/hooks/use-water"
import { formatApiErrorMessage, formatLoadErrorMessage } from "@/lib/error-text"
import { toIsoDate } from "@/lib/date-format"
import { formatDisplayNumber } from "@/lib/number-format"
import { buildWaterCard } from "@/routes/home/lib/water-card"
import { WaterAmountDialog } from "@/routes/home/components/water-amount-dialog"
import { WaterCardLayout } from "@/routes/home/components/water-card-layout"
import { WaterLogSheet } from "@/routes/home/components/water-log-sheet"
import { WaterGlass } from "@/routes/home/components/water-glass"
import { useLoadedFade } from "@/hooks/use-loaded-fade"
import { useNow } from "@/routes/home/hooks/use-now"
import { cn } from "@/lib/utils"
import type { WaterContainer } from "@contracts/water"
import { DEFAULT_REMINDER_TIME } from "@domain/reminder"
import { SectionTitle } from "@/components/section-title"

/** The water card: today's total against the target, a glass, the pace, and the buttons to log water (ADR 0064). Renders nothing while Water is off. */
export function WaterCard() {
  const user = useSessionUser().data ?? null
  const enabled = user?.waterEnabled === true

  return enabled ? <WaterCardBody /> : null
}

function WaterCardBody() {
  const { language, t } = useLanguage()
  const toast = useToast()
  const user = useSessionUser().data ?? null
  const containers = useWaterContainers(true)
  const now = useNow()
  const date = toIsoDate(now)
  const water = useShownWaterToday(date)
  const [isAmountOpen, setIsAmountOpen] = useState(false)
  const [isSheetOpen, setIsSheetOpen] = useState(false)
  const isAmountShownRef = useRef(false)
  const targetMl = user?.waterTargetMl ?? null
  const stopTime = user?.waterStopTime ?? null
  const showError = (error: unknown) =>
    toast.showError(formatApiErrorMessage(language, error))
  const deleteLog = useDeleteWaterLog({ onError: showError })
  const logWater = useLogWater({
    onError: (error) => {
      // The amount form covers the toasts, so it shows its own error.
      if (!isAmountShownRef.current) {
        showError(error)
      }
    },
    onSuccess: (log) => {
      const ml = formatDisplayNumber(language, log.amountMl)

      setIsAmountOpen(false)
      toast.showSuccess(
        log.containerName
          ? t("water.loggedContainer", { ml, name: log.containerName })
          : t("water.logged", { ml }),
        {
          label: t("water.undo"),
          onAction: () => deleteLog.mutate(log),
        },
      )
    },
  })

  // Cleared on unmount, since a save can fail after the user leaves Home with the form open.
  useEffect(() => {
    isAmountShownRef.current = isAmountOpen

    return () => {
      isAmountShownRef.current = false
    }
  }, [isAmountOpen])

  function reload() {
    containers.refetch()
    water.refetch()
  }

  useRefreshOnResume(reload)

  const loadedFade = useLoadedFade(!containers.data || !water.today)

  if (
    !containers.data ||
    !water.today ||
    targetMl === null ||
    stopTime === null
  ) {
    const hasError = containers.isError || water.isError

    return (
      <WaterCardLayout
        actions={
          // Not `LoadError`: the frame's slots keep the card's height, and the button takes the place of the ones that log water.
          hasError ? (
            <Button className="flex-1" onClick={reload} variant="secondary">
              {t("common.retry")}
            </Button>
          ) : (
            <>
              <Skeleton className="size-control" />
              <Skeleton className="h-control flex-1" />
            </>
          )
        }
        glass={<WaterGlass expectedRatio={0} fillRatio={0} state="on_pace" />}
        ideal={hasError ? null : <Skeleton className="h-4 w-1/3" />}
        pace={
          <div className="flex h-lh items-center text-sm">
            {hasError ? null : <Skeleton className="h-4 w-2/3" />}
          </div>
        }
        title={<SectionTitle inCard>{t("water.title")}</SectionTitle>}
        total={
          <div className="-my-1 flex min-h-tap items-center">
            {hasError ? (
              <p className="text-base" role="alert">
                {formatLoadErrorMessage(
                  language,
                  containers.error ?? water.error,
                )}
              </p>
            ) : (
              <Skeleton className="h-8 w-1/2" />
            )}
          </div>
        }
      />
    )
  }

  const { hasPending, logs, totalMl } = water.today
  const {
    defaultContainer,
    expectedRatio,
    fillRatio,
    idealMl,
    otherContainers,
    pace,
  } = buildWaterCard({
    containers: containers.data,
    nowMinutes: now.getHours() * 60 + now.getMinutes(),
    startTime: user?.reminderTime ?? DEFAULT_REMINDER_TIME,
    stopTime,
    targetMl,
    totalMl,
  })
  const hasOtherContainers = otherContainers.length > 0
  const tone = pace.state === "behind" ? "away" : "toward"
  const PaceIcon = pace.state === "behind" ? ClockCountdown : Check

  const isSaving = logWater.isSaving || deleteLog.isPending

  function logContainer({ capacityMl, name }: WaterContainer) {
    setIsSheetOpen(false)
    logWater.log({ amountMl: capacityMl, containerName: name })
  }

  function openAmount() {
    logWater.reset()
    setIsAmountOpen(true)
  }

  return (
    <>
      <WaterCardLayout
        className={loadedFade}
        actions={
          <>
            <Button
              aria-haspopup="dialog"
              aria-label={t("water.otherAmountOpen")}
              className="w-control px-0"
              disabled={isSaving}
              onClick={openAmount}
              variant="secondary"
            >
              <Drop aria-hidden="true" size={18} weight="bold" />
            </Button>
            {/* One split button: the 48 px caret keeps the other containers a full-size tap target beside the default. */}
            <div className="flex min-w-0 flex-1 gap-px">
              {defaultContainer ? (
                <Button
                  aria-label={t("water.add", {
                    capacity: formatDisplayNumber(
                      language,
                      defaultContainer.capacityMl,
                    ),
                    name: defaultContainer.name,
                  })}
                  className={cn(
                    "min-w-0 flex-1 px-3",
                    hasOtherContainers &&
                      "rounded-r-none not-disabled:active:scale-100",
                  )}
                  disabled={isSaving}
                  onClick={() => logContainer(defaultContainer)}
                >
                  <Plus aria-hidden="true" size={18} weight="bold" />
                  <span className="truncate">{defaultContainer.name}</span>
                </Button>
              ) : null}
              {hasOtherContainers ? (
                <Sheet
                  onOpenChange={setIsSheetOpen}
                  open={isSheetOpen}
                  wide="popover"
                >
                  <SheetTrigger asChild>
                    <Button
                      aria-haspopup="dialog"
                      aria-label={t("water.otherContainers")}
                      className={cn(
                        "w-control px-0",
                        defaultContainer
                          ? "rounded-l-none not-disabled:active:scale-100"
                          : "flex-1",
                      )}
                      disabled={isSaving}
                    >
                      <CaretDown aria-hidden="true" size={16} weight="bold" />
                    </Button>
                  </SheetTrigger>
                  <SheetContent align="end" aria-describedby={undefined}>
                    <SheetTitle>{t("water.sheetTitle")}</SheetTitle>
                    <div className="flex flex-col gap-1">
                      {otherContainers.map((container) => (
                        <OptionRow
                          key={container.id}
                          onClick={() => logContainer(container)}
                          value={`${formatDisplayNumber(language, container.capacityMl)} ml`}
                        >
                          {container.name}
                        </OptionRow>
                      ))}
                    </div>
                  </SheetContent>
                </Sheet>
              ) : null}
            </div>
          </>
        }
        glass={
          <WaterGlass
            expectedRatio={expectedRatio}
            fillRatio={fillRatio}
            state={pace.state}
          />
        }
        ideal={
          pace.state === "reached" ? null : (
            <p className="text-xs whitespace-nowrap text-muted-foreground tabular-nums xs:text-sm">
              {t("water.idealNow", {
                ml: formatDisplayNumber(language, idealMl),
              })}
            </p>
          )
        }
        pace={
          <div
            className={cn(
              "flex items-center gap-2 text-sm font-medium",
              toneTextClass[tone],
            )}
            data-slot="water-pace"
            data-state={pace.state}
          >
            <PaceIcon aria-hidden="true" size={16} weight="bold" />
            <span>
              {pace.state === "reached"
                ? t("water.pace.reached")
                : pace.state === "on_pace"
                  ? t("water.pace.onPace")
                  : t("water.pace.behind", {
                      ml: formatDisplayNumber(language, pace.shortfallMl),
                    })}
            </span>
          </div>
        }
        title={
          <SectionTitle inCard>
            <WaterLogSheet
              logs={logs}
              totalMl={totalMl}
              trigger={
                // Its `after:` layer covers the card, so a tap anywhere but the action buttons opens the list.
                // eslint-disable-next-line no-restricted-syntax -- the card's title is itself the button, at its own text size
                <button
                  aria-haspopup="dialog"
                  className="inline-flex items-center outline-none after:absolute after:inset-0 after:rounded-xl after:transition-colors hover:after:bg-foreground/3 focus-visible:after:ring-3 focus-visible:after:ring-ring/50 active:after:bg-foreground/6"
                  type="button"
                >
                  {t("water.title")}
                  <span className="sr-only">, {t("water.logsOpen")}</span>
                  <CaretRight aria-hidden="true" size={14} weight="bold" />
                </button>
              }
            />
            {hasPending ? (
              <span
                className="ml-1 inline-block align-middle"
                data-slot="water-pending"
              >
                <CloudArrowUp aria-hidden="true" size={14} />
                <span className="sr-only">{t("sync.pendingSave")}</span>
              </span>
            ) : null}
          </SectionTitle>
        }
        total={
          <p className="-my-1 flex min-h-tap items-center text-2xl font-bold tabular-nums tall:my-0 tall:text-5xl tall:font-semibold tall:tracking-tight">
            <span>
              {formatDisplayNumber(language, totalMl)}{" "}
              <small className="text-sm font-normal text-muted-foreground tall:block tall:tracking-normal">
                {t("water.ofTarget", {
                  target: formatDisplayNumber(language, targetMl),
                })}
              </small>
            </span>
          </p>
        }
      />
      <WaterAmountDialog
        error={
          logWater.error ? formatApiErrorMessage(language, logWater.error) : ""
        }
        isSaving={isSaving}
        onOpenChange={(open) => !isSaving && setIsAmountOpen(open)}
        onSave={(amountMl) => logWater.log({ amountMl, containerName: null })}
        open={isAmountOpen}
      />
    </>
  )
}
