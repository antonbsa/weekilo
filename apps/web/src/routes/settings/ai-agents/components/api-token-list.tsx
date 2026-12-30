import { useState } from "react"

import { formatApiErrorMessage, formatLoadErrorMessage } from "@/lib/error-text"
import { MAX_API_TOKENS_PER_USER } from "@domain/api-token"
import type { ApiTokenSummary } from "@contracts/api-tokens"
import { useApiTokens, useRevokeApiToken } from "@/hooks/use-api-tokens"
import { LoadError } from "@/components/load-error"
import { LoadingText } from "@/components/loading-text"
import { useOnlineStatus } from "@/hooks/use-online-status"
import { useLanguage } from "@/hooks/use-language"
import { useToast } from "@/hooks/use-toast"
import { AccessRow } from "@/routes/settings/ai-agents/components/access-row"
import { formatApiTokenDetails } from "@/routes/settings/ai-agents/lib/api-token-details"
import { ConfirmationDialog } from "@/components/confirmation-dialog"
import { CreateApiTokenDialog } from "@/routes/settings/ai-agents/components/create-api-token-dialog"
import { SettingsRow } from "@/routes/settings/components/settings-row"

/** Rows where the user lists, creates and revokes personal API tokens. */
export function ApiTokenList() {
  const toast = useToast()
  const { language, t } = useLanguage()
  const tokensQuery = useApiTokens()
  const online = useOnlineStatus()
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [pendingRevoke, setPendingRevoke] = useState<ApiTokenSummary | null>(
    null,
  )
  const revokeMutation = useRevokeApiToken()
  const isRevoking = revokeMutation.isPending
  const tokens = tokensQuery.data ?? []
  const isAtLimit = tokens.length >= MAX_API_TOKENS_PER_USER

  function handleConfirmRevoke() {
    if (!pendingRevoke) {
      return
    }

    revokeMutation.mutate(pendingRevoke.id, {
      onError: (error) =>
        toast.showError(formatApiErrorMessage(language, error)),
      onSettled: () => setPendingRevoke(null),
      onSuccess: () => toast.showSuccess(t("settings.tokens.revoked")),
    })
  }

  return (
    <>
      <p className="py-3 text-xs text-muted-foreground">
        {t("settings.tokens.note")}
      </p>
      {tokensQuery.isPending && (
        <p className="py-3 text-sm text-muted-foreground">
          <LoadingText>{t("common.loading")}</LoadingText>
        </p>
      )}
      {tokensQuery.isError && tokensQuery.data === undefined && (
        <LoadError
          className="py-3"
          message={formatLoadErrorMessage(language, tokensQuery.error)}
          onRetry={() => tokensQuery.refetch()}
        />
      )}

      {tokens.length > 0 && (
        <ul
          aria-label={t("settings.tokens.list")}
          className="divide-y divide-border"
        >
          {tokens.map((token) => (
            <AccessRow
              details={formatApiTokenDetails(language, token, t)}
              key={token.id}
              name={token.name}
              onRevoke={() => setPendingRevoke(token)}
              revokeLabel={t("settings.tokens.revokeLabel", {
                name: token.name,
              })}
            />
          ))}
        </ul>
      )}

      {tokensQuery.data !== undefined &&
        (isAtLimit ? (
          <p className="py-3 text-xs text-muted-foreground">
            {t("settings.tokens.limit", { max: MAX_API_TOKENS_PER_USER })}
          </p>
        ) : (
          <SettingsRow
            disabled={!online}
            label={t("settings.tokens.create")}
            onClick={() => setIsCreateOpen(true)}
            tone="primary"
          />
        ))}

      <CreateApiTokenDialog
        existingNames={tokens.map((token) => token.name)}
        onOpenChange={setIsCreateOpen}
        open={isCreateOpen}
      />

      <ConfirmationDialog
        cancelLabel={t("common.cancel")}
        confirmLabel={t("settings.tokens.revoke")}
        confirmingLabel={t("settings.tokens.revoking")}
        description={t("settings.tokens.revokeDescription", {
          name: pendingRevoke?.name ?? "",
        })}
        isConfirming={isRevoking}
        onConfirm={handleConfirmRevoke}
        onOpenChange={(open) => {
          if (!open && !isRevoking) {
            setPendingRevoke(null)
          }
        }}
        open={pendingRevoke !== null}
        title={t("settings.tokens.revokeTitle")}
      />
    </>
  )
}
