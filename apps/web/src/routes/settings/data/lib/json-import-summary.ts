import type {
  JsonImportPreview,
  JsonImportResult,
} from "@contracts/account-file"
import type { Translate } from "@domain/messages"

/** Toast after a confirmed import, e.g. `Imported: 5 days, 1 goal, 14 water logs`. */
export function formatJsonImportResult(
  result: JsonImportResult,
  t: Translate,
): string {
  return t("settings.importJson.result", {
    days: t("settings.importJson.days", { count: result.measurements }),
    goals: t("settings.importJson.goals", { count: result.goals }),
    logs: t("settings.importJson.logs", { count: result.waterLogs }),
  })
}

/** Whether confirming would write anything. */
export function hasSomethingToImport({
  goals,
  measurements,
  waterLogs,
}: JsonImportPreview): boolean {
  return (
    measurements.created +
      measurements.replacedDates.length +
      goals.created +
      waterLogs.created >
    0
  )
}
