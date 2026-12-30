import { Button } from "@/components/busy-button"
import { useLanguage } from "@/hooks/use-language"
import { useOnlineStatus } from "@/hooks/use-online-status"

type AccessRowProps = {
  details: string
  name: string
  onRevoke: () => void
  revokeLabel: string
}

/** A list item for one token or connected app, with the button that revokes it. */
export function AccessRow({
  details,
  name,
  onRevoke,
  revokeLabel,
}: AccessRowProps) {
  const { t } = useLanguage()
  const online = useOnlineStatus()

  return (
    <li className="flex min-h-control items-center gap-3 py-2">
      <span className="grid min-w-0 flex-1">
        <strong className="truncate text-base font-medium">{name}</strong>
        <span className="text-xs text-muted-foreground tabular-nums">
          {details}
        </span>
      </span>
      {/* The negative margins keep the row's height and the label on the card's inset. */}
      <Button
        aria-label={revokeLabel}
        className="-my-2 -mr-4 -ml-3"
        disabled={!online}
        onClick={onRevoke}
        type="button"
        variant="plain-danger"
      >
        {t("settings.tokens.revoke")}
      </Button>
    </li>
  )
}
