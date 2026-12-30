import { useState } from "react"
import { cn } from "@/lib/utils"
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"

import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/components/ui/segmented-control"
import { Button } from "@/components/busy-button"
import { useLanguage } from "@/hooks/use-language"
import { useCopyFeedback } from "@/routes/settings/hooks/use-copy-feedback"
import { CopyButton } from "@/routes/settings/components/copy-button"
import { CopyStatus } from "@/routes/settings/components/copy-status"
import { SettingsRow } from "@/routes/settings/components/settings-row"

const CLIENTS = [
  { label: "Claude.ai", value: "claude-ai" },
  { label: "Claude Code", value: "claude-code" },
  { label: "ChatGPT", value: "chatgpt" },
] as const

const stepsClass =
  "grid list-decimal gap-2 pl-6 text-base marker:text-muted-foreground"

const codeClass = "font-mono text-sm wrap-anywhere"

type Client = (typeof CLIENTS)[number]["value"]

/** "How to connect" row that opens the per-client steps for adding the MCP server, keeping the long instructions out of Settings. */
export function ConnectAgentDialog({ mcpUrl }: { mcpUrl: string }) {
  const { t } = useLanguage()
  const [client, setClient] = useState<Client>("claude-ai")
  const { copy, copyStatus, isFading, isJustCopied, reset } = useCopyFeedback()
  const command = `claude mcp add --transport http weekilo ${mcpUrl}`

  return (
    <Dialog onOpenChange={(open) => !open && reset()}>
      <DialogTrigger asChild>
        <SettingsRow caret label={t("settings.connect.title")} />
      </DialogTrigger>
      <DialogContent aria-describedby={undefined} className="max-w-dialog-wide">
        <DialogHeader>
          <DialogTitle>{t("settings.connect.title")}</DialogTitle>
        </DialogHeader>
        <DialogBody className="grid gap-4">
          <SegmentedControl
            aria-label={t("settings.connect.client")}
            onValueChange={(value) => {
              setClient(value as Client)
              reset()
            }}
            value={client}
          >
            {CLIENTS.map((option) => (
              <SegmentedControlItem
                className="flex-auto whitespace-nowrap"
                key={option.value}
                value={option.value}
              >
                {option.label}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>

          {client === "claude-ai" && (
            <>
              <ol className={stepsClass}>
                <li>{t("settings.connect.claudeAi.step1")}</li>
                <li>
                  {t("settings.connect.claudeAi.step2")}{" "}
                  <code className={codeClass}>{mcpUrl}</code>.
                </li>
                <li>{t("settings.connect.claudeAi.step3")}</li>
              </ol>
              <p className="text-xs text-muted-foreground">
                {t("settings.connect.claudeAi.team")}
              </p>
            </>
          )}

          {client === "claude-code" && (
            <ol className={stepsClass}>
              <li>
                {t("settings.connect.claudeCode.intro")}
                <div className="mt-2 flex items-start gap-2">
                  <pre
                    className={cn(
                      codeClass,
                      "min-w-0 flex-1 rounded-md bg-muted px-3 py-3 whitespace-pre-wrap",
                    )}
                  >
                    {command}
                  </pre>
                  <CopyButton
                    copied={isJustCopied}
                    label={t("settings.connect.copyCommand")}
                    onCopy={() => copy(command)}
                  />
                </div>
              </li>
              <li>{t("settings.connect.claudeCode.signIn")}</li>
            </ol>
          )}

          {client === "chatgpt" && (
            <ol className={stepsClass}>
              <li>{t("settings.connect.chatGpt.step1")}</li>
              <li>
                {t("settings.connect.chatGpt.step2Before")}{" "}
                <code className={codeClass}>{mcpUrl}</code>{" "}
                {t("settings.connect.chatGpt.step2After")}
              </li>
              <li>{t("settings.connect.chatGpt.step3")}</li>
            </ol>
          )}

          <p className="text-xs text-muted-foreground">
            {t("settings.connect.token")}{" "}
            <code className="font-mono wrap-anywhere">
              Authorization: Bearer &lt;token&gt;
            </code>
            .
          </p>

          {client === "claude-code" && (
            <CopyStatus
              copiedText={t("settings.connect.commandCopied")}
              failedText={t("settings.connect.commandCopyFailed")}
              isFading={isFading}
              status={copyStatus}
            />
          )}
        </DialogBody>

        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="secondary">
              {t("common.close")}
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
