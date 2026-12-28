import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

import type { Goal } from "../../../contracts/goals"
import { OPTIONAL_MEASUREMENT_FIELDS } from "../../../domain/measurement-fields"
import { translate } from "../../../domain/messages"
import {
  DEFAULT_WATER_CONTAINER_ML,
  DEFAULT_WATER_STOP_TIME,
  suggestedWaterTargetMl,
} from "../../../domain/water"
import { DEFAULT_PREVIOUS_WEEKS } from "./dates"
import { buildDefaultSeedMeasurements } from "./seed-data"
import { buildDefaultSeedGoals } from "./seed-goals"
import { buildDefaultSeedWaterLogs } from "./seed-water"
import type { SeedMeasurement, SeedWaterLog } from "./types"
import { seedIdPrefix } from "./types"

const seedTemplatePath = fileURLToPath(
  new URL("./seed-template.sql", import.meta.url),
)
const resetTemplatePath = fileURLToPath(
  new URL("./reset-template.sql", import.meta.url),
)

const SEED_HEIGHT_CM = 180

type SqlValue = string | number | true | null

const devUserIdSql =
  "(SELECT user_id FROM user_identities WHERE provider = 'dev' AND provider_user_id = 'dev')"

/** What one seed run writes besides the settings. */
export type SeedData = {
  measurements: SeedMeasurement[]
  goals: Goal[]
  waterLogs: SeedWaterLog[]
}

/** Every default for `today`, so callers can't combine parts built for different days. */
export function buildDefaultSeedData(
  today: Date,
  previousWeeks = DEFAULT_PREVIOUS_WEEKS,
  now = new Date(),
): SeedData {
  const measurements = buildDefaultSeedMeasurements(today, previousWeeks)

  return {
    measurements,
    goals: buildDefaultSeedGoals(measurements, today, previousWeeks),
    waterLogs: buildDefaultSeedWaterLogs(measurements, today, now),
  }
}

export function buildSeedSql(
  { goals, measurements, waterLogs }: SeedData,
  now = new Date(),
): string {
  const latestWeightKg = measurements.at(-1)?.weightKg ?? null

  return fillTemplate(seedTemplatePath, {
    timestamp: sqlValue(now.toISOString()),
    devUserId: devUserIdSql,
    heightCm: String(SEED_HEIGHT_CM),
    measurementFields: sqlValue(JSON.stringify(OPTIONAL_MEASUREMENT_FIELDS)),
    waterTargetMl: String(suggestedWaterTargetMl(latestWeightKg)),
    waterStopTime: sqlValue(DEFAULT_WATER_STOP_TIME),
    waterContainerName: sqlValue(
      translate("pt-BR", "water.defaultContainerName"),
    ),
    waterContainerMl: String(DEFAULT_WATER_CONTAINER_ML),
    measurementRows: sqlRows(measurements.map(measurementRow)),
    jointPainRows: sqlRows(measurements.flatMap(jointPainRows)),
    goalRows: sqlRows(goals.map(goalRow)),
    waterLogRows: sqlRows(
      waterLogs.map(({ amountMl, date, id, loggedAt }) => [
        id,
        amountMl,
        loggedAt,
        date,
      ]),
    ),
  })
}

/** Clears what the seed fills and the dev user's choices in Settings, keeping the account, its sessions and its API tokens. */
export function buildResetSql(): string {
  return fillTemplate(resetTemplatePath, { devUserId: devUserIdSql })
}

function measurementRow(measurement: SeedMeasurement): SqlValue[] {
  return [
    `${seedIdPrefix}${measurement.date}`,
    measurement.date,
    measurement.weightKg,
    measurement.bodyFatPercentage,
    measurement.musclePercentage,
    measurement.restingMetabolismKcal,
    measurement.waistCm,
    measurement.sleepHours,
    measurement.disposition,
    measurement.alcohol,
    measurement.offProtocol,
    measurement.notes,
  ]
}

function jointPainRows({ date, jointPain }: SeedMeasurement): SqlValue[][] {
  return Object.entries(jointPain).map(([joint, level]) => [
    `${seedIdPrefix}${date}`,
    joint,
    level,
  ])
}

function goalRow(goal: Goal): SqlValue[] {
  return [
    goal.id,
    goal.type,
    goal.targetWeightKg,
    goal.deadline,
    goal.targetBodyFatPercentage,
    goal.targetMusclePercentage,
    goal.targetWaistCm,
    goal.startWeightKg,
    goal.startBodyFatPercentage,
    goal.startMusclePercentage,
    goal.startWaistCm,
    goal.startDate,
    goal.endDate,
  ]
}

function fillTemplate(path: string, values: Record<string, string>): string {
  return readFileSync(path, "utf8").replaceAll(
    /\{\{(\w+)\}\}/g,
    (_, name: string) => {
      if (!(name in values)) {
        throw new Error(`No value for {{${name}}} in ${path}.`)
      }

      return values[name]!
    },
  )
}

/** Compact on purpose: D1 refuses a statement over 100 KB, which is what limits `--weeks`. */
function sqlRows(rows: SqlValue[][]): string {
  return rows.map((row) => `(${row.map(sqlValue).join(",")})`).join(",\n")
}

function sqlValue(value: SqlValue): string {
  if (value === null) {
    return "NULL"
  }

  return typeof value === "string"
    ? `'${value.replaceAll("'", "''")}'`
    : String(Number(value))
}
