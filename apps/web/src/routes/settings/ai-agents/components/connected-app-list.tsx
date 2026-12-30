import { useState } from "react"

import { ConfirmationDialog } from "@/components/confirmation-dialog"
import { LoadError } from "@/components/load-error"
import { LoadingText } from "@/components/loading-text"
import {
  useConnectedApps,
  useRevokeConnectedApp,
} from "@/hooks/use-connected-apps"
import { useLanguage } from "@/hooks/use-language"
import { useToast } from "@/hooks/use-toast"
import { formatApiErrorMessage, formatLoadErrorMessage } from "@/lib/error-text"
import { AccessRow } from "@/routes/settings/ai-agents/components/access-row"
import { formatLocalDate } from "@/routes/settings/ai-agents/lib/local-date"
import type { ConnectedApp } from "@contracts/connected-apps"

/** Rows of the apps the user connected by signing in, each with its revoke. */
export function ConnectedAppList() {
  const toast = useToast()
  const { language, t } = useLanguage()
  const appsQuery = useConnectedApps()
  const revokeMutation = useRevokeConnectedApp()
  const isRevoking = revokeMutation.isPending
  const [isConfirmOpen, setIsConfirmOpen] = useState(false)
  // Kept after closing, so the text doesn't change while the dialog fades out.
  const [chosenApp, setChosenApp] = useState<ConnectedApp | null>(null)

  const describe = (app: ConnectedApp) => ({
    date: formatLocalDate(language, app.connectedAt),
    name: app.name ?? t("consent.unnamed"),
  })

  function handleConfirmRevoke() {
    if (!chosenApp) {
      return
    }

    revokeMutation.mutate(chosenApp.id, {
      onError: (error) =>
        toast.showError(formatApiErrorMessage(language, error)),
      onSettled: () => setIsConfirmOpen(false),
      onSuccess: () => toast.showSuccess(t("settings.connectedApps.revoked")),
    })
  }

  return (
    <>
      {appsQuery.isPending && (
        <p className="py-3 text-sm text-muted-foreground">
          <LoadingText>{t("common.loading")}</LoadingText>
        </p>
      )}
      {appsQuery.isError && appsQuery.data === undefined && (
        <LoadError
          className="py-3"
          message={formatLoadErrorMessage(language, appsQuery.error)}
          onRetry={() => appsQuery.refetch()}
        />
      )}
      {appsQuery.data?.length === 0 && (
        <p className="py-3 text-sm text-muted-foreground">
          {t("settings.connectedApps.none")}
        </p>
      )}
      {appsQuery.data !== undefined && appsQuery.data.length > 0 && (
        <ul
          aria-label={t("settings.connectedApps.section")}
          className="divide-y divide-border"
        >
          {appsQuery.data.map((app) => {
            const { date, name } = describe(app)

            return (
              <AccessRow
                details={t("settings.connectedApps.connectedAt", { date })}
                key={app.id}
                name={name}
                onRevoke={() => {
                  setChosenApp(app)
                  setIsConfirmOpen(true)
                }}
                revokeLabel={t("settings.connectedApps.revokeLabel", {
                  date,
                  name,
                })}
              />
            )
          })}
        </ul>
      )}

      <ConfirmationDialog
        confirmLabel={t("settings.tokens.revoke")}
        confirmingLabel={t("settings.tokens.revoking")}
        description={
          chosenApp
            ? t("settings.connectedApps.revokeDescription", describe(chosenApp))
            : undefined
        }
        isConfirming={isRevoking}
        onConfirm={handleConfirmRevoke}
        onOpenChange={(open) => {
          if (!open && !isRevoking) {
            setIsConfirmOpen(false)
          }
        }}
        open={isConfirmOpen}
        title={t("settings.connectedApps.revokeTitle")}
      />
    </>
  )
}
