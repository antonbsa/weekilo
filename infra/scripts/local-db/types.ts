import type { JointPain } from "../../../contracts/measurements"

export const databaseBinding = "DB"
export const seedIdPrefix = "dev-seed:"

export type SeedMeasurement = {
  date: string
  weightKg: number
  bodyFatPercentage: number | null
  musclePercentage: number | null
  restingMetabolismKcal: number | null
  waistCm: number | null
  sleepHours: number | null
  disposition: number | null
  alcohol: number | null
  jointPain: JointPain
  offProtocol: true | null
  notes: string | null
}

export type SeedWaterLog = {
  id: string
  amountMl: number
  loggedAt: string
  date: string
}

export type ExistingMeasurement = {
  date: string
  id: string
}
