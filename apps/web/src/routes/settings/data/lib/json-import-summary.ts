import type {
  JsonImportPreview,
  JsonImportResult,
} from "@contracts/account-file"
import type { Translate } from "@domain/messages"

/** Toast after a confirmed import, e.g. `Imported: 5 days, 1 goal, 14 days of water`. */
export function formatJsonImportResult(
  result: JsonImportResult,
  t: Translate,
): string {
  return t("settings.importJson.result", {
    days: t("settings.importJson.days", { count: result.measurements }),
    goals: t("settings.importJson.goals", { count: result.goals }),
    water: t("settings.importJson.water", { count: result.water }),
  })
}

/** Whether confirming would write anything. */
export function hasSomethingToImport({
  goals,
  measurements,
  water,
}: JsonImportPreview): boolean {
  return (
    measurements.created +
      measurements.replacedDates.length +
      goals.created +
      water.created >
    0
  )
}
