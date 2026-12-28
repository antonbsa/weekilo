import type { ClientErrorReport } from "@contracts/client-errors"
import { api } from "@/api/client"
import { describeClientError } from "@/lib/client-error"

// An error in a render or a timer can repeat without end.
const MAX_REPORTS = 5
const reported = new Set<string>()

/** Tells the server where the app broke, once per place and open; offline the report is lost (ADR 0080). */
export function reportClientError(
  kind: ClientErrorReport["kind"],
  error: unknown,
) {
  const report = describeClientError(
    kind,
    error,
    globalThis.location?.pathname ?? "/",
  )
  const body = JSON.stringify(report)

  if (!report || reported.has(body) || reported.size === MAX_REPORTS) {
    return
  }

  reported.add(body)
  api("/api/client-errors", {
    body,
    headers: { "content-type": "application/json" },
    // The crash screen's Reload would cut the request short.
    keepalive: true,
    method: "POST",
  }).catch(() => undefined)
}

/** For the background work no screen waits for, whose failure would otherwise leave no trace. */
export const reportSyncError = (error: unknown) =>
  reportClientError("sync", error)

export function reportUncaughtErrors() {
  window.addEventListener("error", ({ error }) =>
    reportClientError("uncaught", error),
  )
  window.addEventListener("unhandledrejection", ({ reason }) =>
    reportClientError("uncaught", reason),
  )
}
