import type { ReactNode } from "react"
import { CaretRight } from "@phosphor-icons/react/dist/csr/CaretRight"

import { Button } from "@/components/busy-button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { useLanguage } from "@/hooks/use-language"

export type ImportDetail = {
  items: Array<{ key: string; label: string; value?: string }>
  subtitle: string | null
  title: string
}

/** The frame of an import preview: closed with no `children`, and without a write button with no `action`. */
export function ImportDialog({
  action,
  children,
  isImporting,
  onCancel,
  title,
}: {
  action: { label: string; onConfirm: () => void } | null
  children: ReactNode
  isImporting: boolean
  onCancel: () => void
  title: string
}) {
  const { t } = useLanguage()

  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open && !isImporting) {
          onCancel()
        }
      }}
      open={children !== null}
    >
      <DialogContent
        aria-describedby={undefined}
        className="flex flex-col overflow-y-hidden"
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>

        {children !== null && (
          // The rows clip their content, so without `auto-rows-max` a short dialog would squash them instead of scrolling.
          <div className="-mr-6 grid min-h-0 flex-1 gap-3 overflow-y-auto pr-6 wide:auto-rows-max">
            {children}
          </div>
        )}

        <DialogFooter>
          <Button
            disabled={isImporting}
            onClick={onCancel}
            type="button"
            variant="secondary"
          >
            {t("common.cancel")}
          </Button>
          {action && (
            <Button
              busy={isImporting}
              busyLabel={t("settings.import.importing")}
              disabled={isImporting}
              onClick={action.onConfirm}
              type="button"
            >
              {action.label}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** One number of what the import would do. */
export function ImportCount({
  label,
  value,
}: {
  label: string
  value: number
}) {
  return (
    <div className="rounded-lg bg-muted px-3 py-2 text-center">
      <dd className="text-xl font-semibold">{value}</dd>
      <dt className="text-xs text-muted-foreground">{label}</dt>
    </div>
  )
}

/** A full-width row that opens the complete list in a sheet or a second dialog, so the preview keeps one row per group however long the list is. */
export function ImportDetailRow({
  children,
  count,
  detail,
}: {
  children: ReactNode
  count: string
  detail: ImportDetail
}) {
  const { t } = useLanguage()

  return (
    <Sheet wide="dialog">
      <SheetTrigger asChild>
        {/* eslint-disable-next-line no-restricted-syntax -- the preview's detail row has its own padding, pressed state and text sizes */}
        <button
          className="flex min-h-control w-full items-center gap-2 px-3 py-2 text-left text-base outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset active:bg-border"
          type="button"
        >
          <span className="flex min-w-0 flex-1 flex-col">{children}</span>
          <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
            {count}
          </span>
          <CaretRight
            aria-hidden
            className="shrink-0 text-muted-foreground"
            size={20}
            weight="bold"
          />
        </button>
      </SheetTrigger>
      <SheetContent
        aria-describedby={undefined}
        className="flex flex-col wide:max-w-dialog-reading"
      >
        <SheetHeader>
          <SheetTitle>{detail.title}</SheetTitle>
          {detail.subtitle && (
            <p className="text-xs text-muted-foreground">{detail.subtitle}</p>
          )}
        </SheetHeader>
        <ul className="-mr-4 min-h-0 flex-1 divide-y divide-border overflow-y-auto pr-4 tabular-nums">
          {detail.items.map((item) => (
            <li
              className="flex justify-between gap-3 py-3 text-base"
              key={item.key}
            >
              <span>{item.label}</span>
              {item.value !== undefined && (
                <span className="min-w-0 text-right wrap-anywhere text-muted-foreground">
                  {item.value}
                </span>
              )}
            </li>
          ))}
        </ul>
        <SheetFooter>
          <SheetClose asChild>
            <Button type="button" variant="secondary">
              {t("common.close")}
            </Button>
          </SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
