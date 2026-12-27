/** Scrolls the page to the top, smoothly unless the user asked for reduced motion. */
export function scrollToTopOf(target: Element | Window | null) {
  const isReduced = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches

  target?.scrollTo({ behavior: isReduced ? "auto" : "smooth", top: 0 })
}

export function scrollDocumentToTop() {
  scrollToTopOf(window)
}
