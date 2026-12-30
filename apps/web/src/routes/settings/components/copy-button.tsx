import { IconButton } from "@/components/ui/icon-button"
import { CopyIcon } from "@/routes/settings/components/copy-icon"

type CopyButtonProps = {
  copied: boolean
  label: string
  onCopy: () => void
}

/** An icon button after a copyable value; the negative margin lines the icon up with the inset of what holds it. */
export function CopyButton({ copied, label, onCopy }: CopyButtonProps) {
  return (
    <IconButton aria-label={label} className="-mr-3" onClick={onCopy}>
      <CopyIcon copied={copied} />
    </IconButton>
  )
}
