import { PageTitle } from "@/components/page-title"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { useCopyFeedback } from "@/routes/settings/hooks/use-copy-feedback"
import { useLanguage } from "@/hooks/use-language"
import { useToast } from "@/hooks/use-toast"
import { ApiTokenList } from "@/routes/settings/ai-agents/components/api-token-list"
import { ConnectedAppList } from "@/routes/settings/ai-agents/components/connected-app-list"
import { ConnectAgentDialog } from "@/routes/settings/ai-agents/components/connect-agent-dialog"
import { BackLink } from "@/components/back-link"
import { CopyButton } from "@/routes/settings/components/copy-button"
import { SettingsSection } from "@/routes/settings/components/settings-row"

/** Settings subscreen with everything about agent access: the MCP URL and the setup guide, the connected apps and the API tokens. */
export function AiAgentsScreen() {
  const mcpUrl = `${window.location.origin}/mcp`
  const { copy, isJustCopied } = useCopyFeedback()
  const toast = useToast()
  const { t } = useLanguage()

  // A toast, not an inline line: this section is not in a modal, so the toast region stays announced.
  function copyUrl() {
    copy(mcpUrl).then((copied) =>
      copied
        ? toast.showSuccess(t("settings.aiAgents.urlCopied"))
        : toast.showError(t("settings.aiAgents.urlCopyFailed")),
    )
  }

  return (
    <>
      <BackLink />
      <PageTitle>{t("settings.aiAgents.section")}</PageTitle>
      <Card
        aria-label={t("settings.aiAgents.section")}
        className="divide-y divide-border"
        role="region"
      >
        <div className="grid gap-2 py-3">
          <p className="text-xs text-muted-foreground">
            {t("settings.aiAgents.intro")}
          </p>
          <div className="flex items-center gap-2">
            <Input
              aria-label={t("settings.aiAgents.urlLabel")}
              className="bg-muted px-3 font-mono"
              onFocus={(event) => event.target.select()}
              readOnly
              spellCheck={false}
              value={mcpUrl}
            />
            <CopyButton
              copied={isJustCopied}
              label={t("settings.aiAgents.copyUrl")}
              onCopy={copyUrl}
            />
          </div>
        </div>

        <ConnectAgentDialog mcpUrl={mcpUrl} />
      </Card>

      <SettingsSection
        id="connected-apps-title"
        title={t("settings.connectedApps.section")}
      >
        <ConnectedAppList />
      </SettingsSection>

      <SettingsSection id="api-tokens-title" title={t("settings.tokens.list")}>
        <ApiTokenList />
      </SettingsSection>
    </>
  )
}
