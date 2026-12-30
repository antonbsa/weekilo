import type {
  AccountFile,
  JsonImportPreview,
  JsonImportResult,
} from "@contracts/account-file"
import type { RequestRepositories } from "../../http/request-repositories"

/** What importing the file would add, replace and ignore, with nothing written. */
export async function previewAccountImport(
  repositories: Pick<RequestRepositories, "accountData" | "measurements">,
  file: AccountFile,
): Promise<JsonImportPreview> {
  const [storedDates, overlappingStarts, waterDates] = await Promise.all([
    repositories.measurements.listDates(),
    repositories.accountData.overlappingGoalStarts(file),
    repositories.accountData.newWaterDates(file),
  ])
  const stored = new Set(storedDates)
  const replacedDates = file.measurements
    .map(({ date }) => date)
    .filter((date) => stored.has(date))
    .sort()
  const ignoredGoals = file.goals.filter(({ startDate }) =>
    overlappingStarts.has(startDate),
  )
  const countLogs = (dates: typeof waterDates) =>
    dates.reduce((total, { count }) => total + count, 0)
  const refused = waterDates.filter(({ isRefused }) => isRefused)

  return {
    exportedAt: file.exportedAt,
    measurements: {
      created: file.measurements.length - replacedDates.length,
      replacedDates,
    },
    goals: {
      created: file.goals.length - ignoredGoals.length,
      ignored: ignoredGoals.map(
        ({ endDate, startDate, targetWeightKg, type }) => ({
          type,
          targetWeightKg,
          startDate,
          endDate,
        }),
      ),
    },
    waterLogs: {
      created: countLogs(waterDates) - countLogs(refused),
      alreadyStored: file.waterLogs.length - countLogs(waterDates),
      refusedDates: refused.map(({ date }) => date).sort(),
    },
  }
}

/** Writes the whole file or nothing, by the same rules the preview shows. */
export async function importAccount(
  repositories: Pick<RequestRepositories, "accountData">,
  file: AccountFile,
): Promise<JsonImportResult> {
  const added = await repositories.accountData.import(file)

  return { measurements: file.measurements.length, ...added }
}
