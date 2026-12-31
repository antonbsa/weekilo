import { useState, type ReactNode } from "react"

import { Trash } from "@phosphor-icons/react/dist/csr/Trash"
import { X } from "@phosphor-icons/react/dist/csr/X"

import { Button } from "@/components/busy-button"
import { ConfirmationDialog } from "@/components/confirmation-dialog"
import { IconButton } from "@/components/ui/icon-button"
import {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetFooter,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { useIsWideScreen } from "@/hooks/use-is-wide-screen"
import { useLanguage } from "@/hooks/use-language"
import { useDeleteWaterLog } from "@/hooks/use-water"
import { formatClockTime } from "@/lib/date-format"
import { formatApiErrorMessage } from "@/lib/error-text"
import { formatDisplayNumber } from "@/lib/number-format"
import type { DeviceWaterLog } from "@/lib/water-queue"
import { stackWaterLogs } from "@/routes/home/lib/stack-water-logs"

type WaterLogSheetProps = {
  logs: readonly DeviceWaterLog[]
  totalMl: number
  /** The button that opens the sheet. */
  trigger: ReactNode
}

/** Today's Water logs, latest first, stacked by minute; each row's button deletes one log. */
export function WaterLogSheet({ logs, totalMl, trigger }: WaterLogSheetProps) {
  const { language, t } = useLanguage()
  const isWide = useIsWideScreen()
  const [selected, setSelected] = useState<DeviceWaterLog | null>(null)
  const [isConfirming, setIsConfirming] = useState(false)
  // Its error shows in the sheet, which covers the toasts.
  const deleteLog = useDeleteWaterLog({})
  const describe = (log: DeviceWaterLog) => ({
    ml: formatDisplayNumber(language, log.amountMl),
    name: log.containerName ?? t("water.unnamedLog"),
    time: formatClockTime(log.loggedAt),
  })

  const details = selected ? describe(selected) : null

  return (
    <Sheet onOpenChange={() => deleteLog.reset()} wide="dialog">
      <SheetTrigger asChild>{trigger}</SheetTrigger>
      <SheetContent aria-describedby={undefined}>
        <div className="flex items-center gap-2">
          <div className="flex min-w-0 flex-1 items-baseline justify-between gap-3">
            <SheetTitle>{t("water.logsTitle")}</SheetTitle>
            <span className="shrink-0 text-base font-semibold tabular-nums">
              {formatDisplayNumber(language, totalMl)} ml
            </span>
          </div>
          {isWide ? (
            // The negative margins keep the title row's height and line the icon up with the rows' trash.
            <SheetClose asChild>
              <IconButton
                aria-label={t("common.close")}
                className="-my-2 -mr-3"
              >
                <X aria-hidden="true" />
              </IconButton>
            </SheetClose>
          ) : null}
        </div>
        {deleteLog.error ? (
          <p className="text-sm text-destructive" role="alert">
            {formatApiErrorMessage(language, deleteLog.error)}
          </p>
        ) : null}
        {logs.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("water.logsEmpty")}
          </p>
        ) : (
          <SheetBody>
            <ul
              aria-label={t("water.logsTitle")}
              className="divide-y divide-border"
            >
              {stackWaterLogs(logs).map(({ count, log, totalMl }) => {
                const { ml, name, time } = describe(log)

                return (
                  <li
                    className="flex min-h-control items-center gap-1 py-1"
                    key={log.id}
                  >
                    <span className="grid min-w-0 flex-1 pr-2">
                      <span className="flex items-baseline gap-1 text-base">
                        <span className="truncate font-medium">{name}</span>
                        {count > 1 ? (
                          <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
                            {t("water.logTimes", { times: count })}
                          </span>
                        ) : null}
                      </span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {time}
                      </span>
                    </span>
                    <span className="shrink-0 text-base tabular-nums">
                      {formatDisplayNumber(language, totalMl)} ml
                    </span>
                    {/* The negative margin lines the icon up with the sheet's inset. */}
                    <IconButton
                      aria-label={t("water.deleteLog", { ml, name, time })}
                      className="-mr-3"
                      onClick={() => {
                        setSelected(log)
                        setIsConfirming(true)
                      }}
                    >
                      <Trash aria-hidden="true" />
                    </IconButton>
                  </li>
                )
              })}
            </ul>
          </SheetBody>
        )}
        {isWide ? null : (
          <SheetFooter>
            <SheetClose asChild>
              <Button type="button" variant="secondary">
                {t("common.done")}
              </Button>
            </SheetClose>
          </SheetFooter>
        )}
        <ConfirmationDialog
          confirmLabel={t("common.delete")}
          confirmingLabel={t("common.deleting")}
          description={
            details
              ? `${details.name} · ${details.ml} ml, ${details.time}`
              : undefined
          }
          isConfirming={deleteLog.isPending}
          onConfirm={() => {
            if (selected) {
              deleteLog.mutate(selected, {
                onSettled: () => setIsConfirming(false),
              })
            }
          }}
          onOpenChange={(open) => !deleteLog.isPending && setIsConfirming(open)}
          open={isConfirming}
          title={t("water.deleteTitle")}
        />
      </SheetContent>
    </Sheet>
  )
}
