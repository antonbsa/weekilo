import { CaretLeft } from "@phosphor-icons/react/dist/csr/CaretLeft"
import type { ComponentProps } from "react"
import { Link, useLocation } from "react-router"
import { useLanguage } from "@/hooks/use-language"
import { readOrigin, useLeavePage } from "@/hooks/use-tab-navigate"
import { IconButton } from "@/components/ui/icon-button"

/** The round link from a subscreen back to the screen above it. */
export function BackLink({
  to = "/settings",
  ...props
}: Partial<Pick<ComponentProps<typeof Link>, "onClick" | "to">>) {
  const { t } = useLanguage()

  return (
    <IconButton
      aria-label={t("settings.back")}
      asChild
      className="mt-2"
      variant="outline"
    >
      <Link to={to} {...props}>
        <CaretLeft aria-hidden="true" weight="bold" />
      </Link>
    </IconButton>
  )
}

/** The back link of a screen that several others open: to the one it came from, or to `fallback`. */
export function OriginBackLink({ fallback }: { fallback: string }) {
  const { state } = useLocation()
  const leavePage = useLeavePage()
  const origin = readOrigin(state, fallback)

  return (
    <BackLink
      onClick={(event) => {
        event.preventDefault()
        leavePage(origin)
      }}
      to={origin}
    />
  )
}
