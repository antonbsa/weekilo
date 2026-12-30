import { ACCOUNT_FILE_VERSION, type AccountFile } from "@contracts/account-file"
import type { RequestRepositories } from "../../http/request-repositories"

/** Everything the account recorded, whatever its fields, units and Water settings show. */
export async function exportAccount(
  repositories: Pick<
    RequestRepositories,
    "goals" | "measurements" | "waterLogs"
  >,
  now = new Date(),
): Promise<AccountFile> {
  const [measurements, goals, waterLogs] = await Promise.all([
    repositories.measurements.list({ order: "asc" }),
    repositories.goals.list(),
    repositories.waterLogs.list(),
  ])

  // Fields are listed one by one so the file's format changes only on purpose.
  return {
    version: ACCOUNT_FILE_VERSION,
    exportedAt: now.toISOString(),
    measurements: measurements.map((measurement) => ({
      date: measurement.date,
      weightKg: measurement.weightKg,
      bodyFatPercentage: measurement.bodyFatPercentage,
      musclePercentage: measurement.musclePercentage,
      restingMetabolismKcal: measurement.restingMetabolismKcal,
      waistCm: measurement.waistCm,
      sleepHours: measurement.sleepHours,
      disposition: measurement.disposition,
      energy: measurement.energy,
      alcohol: measurement.alcohol,
      offProtocol: measurement.offProtocol,
      sick: measurement.sick,
      jointPain: measurement.jointPain,
      notes: measurement.notes,
      createdAt: measurement.createdAt,
      updatedAt: measurement.updatedAt,
    })),
    goals: goals.map((goal) => ({
      type: goal.type,
      targetWeightKg: goal.targetWeightKg,
      toleranceKg: goal.toleranceKg,
      deadline: goal.deadline,
      weeklyRateKg: goal.weeklyRateKg,
      targetBodyFatPercentage: goal.targetBodyFatPercentage,
      targetMusclePercentage: goal.targetMusclePercentage,
      targetWaistCm: goal.targetWaistCm,
      startWeightKg: goal.startWeightKg,
      startBodyFatPercentage: goal.startBodyFatPercentage,
      startMusclePercentage: goal.startMusclePercentage,
      startWaistCm: goal.startWaistCm,
      startDate: goal.startDate,
      endDate: goal.endDate,
    })),
    waterLogs: waterLogs.map((log) => ({
      id: log.id,
      amountMl: log.amountMl,
      loggedAt: log.loggedAt,
      date: log.date,
      containerName: log.containerName ?? null,
    })),
  }
}
