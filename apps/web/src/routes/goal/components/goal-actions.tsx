import { useState } from "react"

import { Button } from "@/components/busy-button"
import { ConfirmationDialog } from "@/components/confirmation-dialog"
import { useEndGoal } from "@/hooks/use-goal"
import { useIsWideScreen } from "@/hooks/use-is-wide-screen"
import { useLanguage } from "@/hooks/use-language"
import { useOnlineStatus } from "@/hooks/use-online-status"
import { useTabNavigate } from "@/hooks/use-tab-navigate"
import { cn } from "@/lib/utils"

/** What can be done with the goal in force. Every action needs a connection. */
export function GoalActions() {
  const { t } = useLanguage()
  const isWide = useIsWideScreen()
  const online = useOnlineStatus()
  const { openPage } = useTabNavigate()
  const endMutation = useEndGoal()
  const isEnding = endMutation.isPending
  const [isEndOpen, setIsEndOpen] = useState(false)

  return (
    <div className="mt-4">
      <div className="grid grid-cols-2 gap-2">
        <Button
          disabled={!online}
          onClick={() => openPage("/goal/edit")}
          type="button"
          variant="secondary"
        >
          {t("goal.adjust")}
        </Button>
        <Button
          disabled={!online}
          onClick={() => openPage("/goal/new")}
          type="button"
          variant="secondary"
        >
          {t("goal.title.new")}
        </Button>
      </div>
      <div className={cn("mt-2 flex", isWide ? "-ml-1" : "justify-center")}>
        <Button
          disabled={!online}
          onClick={() => setIsEndOpen(true)}
          type="button"
          variant="plain-danger"
        >
          {t("settings.goal.end")}
        </Button>
      </div>
      <ConfirmationDialog
        cancelLabel={t("common.cancel")}
        confirmLabel={t("settings.goal.endConfirm")}
        confirmingLabel={t("settings.goal.ending")}
        description={t("settings.goal.endDescription")}
        isConfirming={isEnding}
        onConfirm={() =>
          endMutation.mutate(undefined, {
            onSettled: () => setIsEndOpen(false),
          })
        }
        onOpenChange={(open) => !isEnding && setIsEndOpen(open)}
        open={isEndOpen}
        title={t("settings.goal.endTitle")}
      />
    </div>
  )
}
