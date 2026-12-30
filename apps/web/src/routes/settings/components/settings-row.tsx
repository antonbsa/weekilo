import type { ComponentProps, ReactNode } from "react"
import { CaretRight } from "@phosphor-icons/react/dist/csr/CaretRight"
import { Link } from "react-router"

import { Card } from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"
import { SectionTitle } from "@/components/section-title"

/** A 48px row: label (with an optional note under it) on the left, value or control on the right. */
export const settingsRowClass =
  "flex min-h-control w-full items-center justify-between gap-3 rounded-none py-2 text-left text-base outline-none select-none touch-callout-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset disabled:text-muted-foreground"

/** A group title (16px above, 8px below), with an optional note under it, and its card of rows. */
export function SettingsSection({
  children,
  className,
  id,
  note,
  title,
}: {
  children: ReactNode
  className?: string
  id: string
  note?: ReactNode
  title: string
}) {
  return (
    <>
      <SectionTitle id={id} note={note}>
        {title}
      </SectionTitle>
      <Card
        aria-labelledby={id}
        className={cn("divide-y divide-border", className)}
        role="region"
      >
        {children}
      </Card>
    </>
  )
}

/** A row label with an optional 12px note under it. */
export function SettingsRowText({
  children,
  note,
}: {
  children: ReactNode
  note?: ReactNode
}) {
  return (
    <span className="grid min-w-0 flex-1 gap-1">
      <span>{children}</span>
      {note ? (
        <span className="text-xs text-muted-foreground">{note}</span>
      ) : null}
    </span>
  )
}

const toneClass = {
  default: "",
  primary: "text-primary",
  destructive: "text-destructive",
}

type SettingsRowProps = {
  /** Whether the row's action is running: a spinner shows after the label, which stays in place. */
  busy?: boolean
  caret?: boolean
  icon?: ReactNode
  label: ReactNode
  note?: ReactNode
  tone?: keyof typeof toneClass
  value?: ReactNode
} & (
  | (Omit<ComponentProps<"button">, "children" | "type" | "value"> & {
      to?: never
    })
  | Omit<ComponentProps<typeof Link>, "children">
)

/** A tappable settings row: a link when it has `to`, otherwise a button, which can be the trigger of a sheet or dialog. */
export function SettingsRow({
  busy,
  caret = false,
  className,
  icon,
  label,
  note,
  tone = "default",
  value,
  ...props
}: SettingsRowProps) {
  const rowClass = cn(
    settingsRowClass,
    "transition-opacity not-disabled:row-wash not-disabled:active:opacity-60",
    toneClass[tone],
    className,
  )
  const text = busy ? (
    <span className="inline-flex items-center gap-2">
      {label}
      {/* Held back so an action that ends at once doesn't flash it. */}
      <span className="animate-in delay-200 fill-mode-backwards fade-in-0">
        <Spinner />
      </span>
    </span>
  ) : (
    label
  )
  const content = (
    <>
      {icon ? (
        <span
          aria-hidden="true"
          className="flex-none text-muted-foreground [&_svg]:size-icon"
        >
          {icon}
        </span>
      ) : null}
      {icon || note ? (
        <SettingsRowText note={note}>{text}</SettingsRowText>
      ) : (
        text
      )}
      {value !== undefined || caret ? (
        <span className="flex min-w-0 items-center gap-1 text-muted-foreground tabular-nums">
          {value}
          {caret ? (
            <CaretRight
              aria-hidden
              className="flex-none"
              size={20}
              weight="bold"
            />
          ) : null}
        </span>
      ) : null}
    </>
  )

  return props.to === undefined ? (
    // eslint-disable-next-line no-restricted-syntax -- SettingsRow is the shared button for Settings rows
    <button {...props} aria-busy={busy} className={rowClass} type="button">
      {content}
    </button>
  ) : (
    <Link {...props} className={rowClass}>
      {content}
    </Link>
  )
}
