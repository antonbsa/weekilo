import { ChartLineUp } from "@phosphor-icons/react/dist/csr/ChartLineUp"
import { GearSix } from "@phosphor-icons/react/dist/csr/GearSix"
import { House } from "@phosphor-icons/react/dist/csr/House"
import { List } from "@phosphor-icons/react/dist/csr/List"
import { useQuery } from "@tanstack/react-query"

import { lookupQuery } from "@/hooks/use-measurements"
import { useOutboxEntry } from "@/hooks/use-outbox"
import { getTodayIsoDate } from "@/lib/date-format"
import { overlayLookup } from "@/lib/outbox-overlay"
import { isSettingsScreen } from "@/lib/settings-screens"

/** The screens of the tab bar and the sidebar, in order. */
export const DESTINATIONS = [
  { icon: House, label: "nav.home", to: "/" },
  { icon: List, label: "nav.history", to: "/history" },
  { icon: ChartLineUp, label: "nav.trends", to: "/trends" },
  { icon: GearSix, label: "nav.settings", to: "/settings" },
] as const

/** Whether a screen of `DESTINATIONS`, or a subscreen of it, is the one shown. */
export function isDestinationShown(path: string, pathname: string): boolean {
  return path === "/settings"
    ? isSettingsScreen(pathname)
    : pathname === path || (path !== "/" && pathname.startsWith(`${path}/`))
}

/** Where the button that logs or edits today goes; an offline save or delete counts, and a pending or failed lookup counts as no record. */
export function useTodayEntry() {
  const today = getTodayIsoDate()
  const lookup = useQuery(lookupQuery(today)).data ?? null

  return {
    hasRecord: overlayLookup(useOutboxEntry(today), lookup, null) !== null,
    to: `/entry?date=${today}`,
  }
}
