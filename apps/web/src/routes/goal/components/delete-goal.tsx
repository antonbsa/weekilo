import { useState } from "react"

import { Button } from "@/components/busy-button"
import { ConfirmationDialog } from "@/components/confirmation-dialog"
import { useIsWideScreen } from "@/hooks/use-is-wide-screen"
import { useLanguage } from "@/hooks/use-language"
import { useOnlineStatus } from "@/hooks/use-online-status"
import { cn } from "@/lib/utils"

/** The last action of a past goal's page. Success leaves the page, so only a failure closes the dialog. */
export function DeleteGoal({
  isDeleting,
  onConfirm,
}: {
  isDeleting: boolean
  onConfirm: (onFailed: () => void) => void
}) {
  const { t } = useLanguage()
  const isWide = useIsWideScreen()
  const online = useOnlineStatus()
  const [isOpen, setIsOpen] = useState(false)

  return (
    <div className={cn("mt-4 flex", isWide ? "-ml-1" : "justify-center")}>
      <Button
        disabled={!online}
        onClick={() => setIsOpen(true)}
        type="button"
        variant="plain-danger"
      >
        {t("goal.delete")}
      </Button>
      <ConfirmationDialog
        cancelLabel={t("common.cancel")}
        confirmLabel={t("goal.delete.confirm")}
        confirmingLabel={t("goal.delete.confirming")}
        description={t("goal.delete.description")}
        isConfirming={isDeleting}
        onConfirm={() => onConfirm(() => setIsOpen(false))}
        onOpenChange={(open) => !isDeleting && setIsOpen(open)}
        open={isOpen}
        title={t("goal.delete.title")}
      />
    </div>
  )
}
