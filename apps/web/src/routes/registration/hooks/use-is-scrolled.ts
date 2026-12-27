import { useSyncExternalStore } from "react"

function subscribe(onChange: () => void) {
  window.addEventListener("scroll", onChange, { passive: true })

  return () => window.removeEventListener("scroll", onChange)
}

const isScrolled = () => window.scrollY > 0

/** Whether the document is scrolled away from its top. */
export function useIsScrolled(): boolean {
  return useSyncExternalStore(subscribe, isScrolled)
}
