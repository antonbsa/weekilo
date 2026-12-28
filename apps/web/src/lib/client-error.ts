import type { ClientErrorReport } from "@contracts/client-errors"
import { ApiError } from "@errors"

// Chrome, Safari and Firefox, in this order; the class alone is a TypeError, as in most bugs.
const LOST_CONNECTION =
  /^(Failed to fetch|Load failed|NetworkError when attempting to fetch resource)/
// What a request or a query rejects with when the app itself gave it up.
const CANCELLED = ["AbortError", "CancelledError"]
// Only the build's own files: a browser extension runs, and fails, on the same page.
const FRAME = /\/assets\/([\w-]+\.js:\d+:\d+)/g
const MAX_FRAMES = 5

const isError = (error: unknown): error is Error =>
  error instanceof Error ||
  (typeof DOMException !== "undefined" && error instanceof DOMException)

/** An error the app is written to meet: an answer from the API, a lost connection or a request it cancelled. */
function isExpected(error: unknown) {
  return (
    error instanceof ApiError ||
    (isError(error) &&
      (LOST_CONNECTION.test(error.message) || CANCELLED.includes(error.name)))
  )
}

/**
 * What the server is told about an error, or null when there is nothing to fix in the app.
 * The message stays on the device: a parser quotes the data it failed on.
 */
export function describeClientError(
  kind: ClientErrorReport["kind"],
  error: unknown,
  pathname: string,
): ClientErrorReport | null {
  const stack = isError(error) ? (error.stack ?? "") : ""
  const frames = [...stack.matchAll(FRAME)]
    .map(([, frame]) => frame!)
    .slice(0, MAX_FRAMES)

  // A crash shows its own screen, whatever caused it.
  if (kind !== "crash" && isExpected(error)) {
    return null
  }

  if (kind === "uncaught" && frames.length === 0) {
    return null
  }

  return {
    frames,
    kind,
    name:
      isError(error) && /^[A-Za-z]{1,40}$/.test(error.name)
        ? error.name
        : "UnknownError",
    path: /^\/[a-z/-]{0,60}$/.test(pathname) ? pathname : "/",
  }
}
