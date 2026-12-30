import * as z from "zod"

import { isDateOnly } from "../domain/date"
import { validateGoalInput } from "../domain/goal"
import { isJointPainLevel } from "../domain/joints"
import {
  isWithinMeasurementLimit,
  normalizeNotes,
  type MEASUREMENT_LIMITS,
} from "../domain/measurement"
import { Goal } from "./goals"
import { DateOnly, JointKey, Measurement } from "./measurements"

/** The format of the file the app writes. Any change to its shape raises it, and the import keeps reading the older ones (ADR 0083). */
export const ACCOUNT_FILE_VERSION = 1

const limited = (field: keyof typeof MEASUREMENT_LIMITS) =>
  z.number().refine((value) => isWithinMeasurementLimit(field, value))

/** A stored measurement without its id, which is unique across accounts and so can't be restored into another one. */
export const AccountFileMeasurement = Measurement.omit({ id: true }).extend({
  date: DateOnly,
  weightKg: limited("weightKg"),
  bodyFatPercentage: limited("bodyFatPercentage").nullable(),
  musclePercentage: limited("musclePercentage").nullable(),
  restingMetabolismKcal: limited("restingMetabolismKcal").nullable(),
  waistCm: limited("waistCm").nullable(),
  sleepHours: limited("sleepHours").nullable(),
  disposition: limited("disposition").nullable(),
  energy: limited("energy").nullable(),
  alcohol: limited("alcohol").nullable(),
  jointPain: z.partialRecord(JointKey, z.number().refine(isJointPainLevel)),
  notes: z
    .string()
    .nullable()
    .transform((value) => (value === null ? null : normalizeNotes(value))),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})
export type AccountFileMeasurement = z.infer<typeof AccountFileMeasurement>

/** A goal version, ended or active, under the rules it was saved with; its past deadline is valid. */
export const AccountFileGoal = Goal.omit({ id: true })
  .extend({
    startWeightKg: limited("weightKg"),
    startBodyFatPercentage: limited("bodyFatPercentage").nullable(),
    startMusclePercentage: limited("musclePercentage").nullable(),
    startWaistCm: limited("waistCm").nullable(),
    startDate: DateOnly,
    endDate: DateOnly.nullable(),
  })
  .superRefine((goal, context) => {
    const checked = isDateOnly(goal.startDate)
      ? validateGoalInput(goal, goal.startDate, null, goal)
      : null

    if (checked && !checked.ok) {
      context.addIssue({ code: "custom", path: [checked.field] })
    }

    if (goal.endDate !== null && goal.endDate < goal.startDate) {
      context.addIssue({ code: "custom", path: ["endDate"] })
    }
  })
export type AccountFileGoal = z.infer<typeof AccountFileGoal>

/** The Daily water total of a date with water, without its single logs. */
export const AccountFileWater = z.strictObject({
  date: DateOnly,
  totalMl: z.number().int().positive(),
})
export type AccountFileWater = z.infer<typeof AccountFileWater>

/** Response of `GET /api/export/json` and body of the JSON import: everything the user recorded, in kg, cm and ml, oldest first. */
export const AccountFile = z.strictObject({
  version: z.literal(ACCOUNT_FILE_VERSION),
  exportedAt: z.iso.datetime(),
  measurements: z.array(AccountFileMeasurement),
  goals: z.array(AccountFileGoal),
  water: z.array(AccountFileWater),
})
export type AccountFile = z.infer<typeof AccountFile>

/** Response of `POST /api/import/json/preview`: what the import would do, with nothing written. */
export const JsonImportPreview = z.strictObject({
  exportedAt: z.string(),
  measurements: z.strictObject({
    created: z.number(),
    /** The file's dates that already have a measurement, ascending. */
    replacedDates: z.array(z.string()),
  }),
  goals: z.strictObject({
    created: z.number(),
    /** The file's goals that overlap one in the account. */
    ignored: z.array(
      Goal.pick({
        type: true,
        targetWeightKg: true,
        startDate: true,
        endDate: true,
      }),
    ),
  }),
  water: z.strictObject({
    created: z.number(),
    /** The file's dates that already have water in the account, ascending. */
    ignoredDates: z.array(z.string()),
  }),
})
export type JsonImportPreview = z.infer<typeof JsonImportPreview>

/** Response of `POST /api/import/json`: how many of each were written, replaced days included. */
export const JsonImportResult = z.strictObject({
  measurements: z.number(),
  goals: z.number(),
  /** Dates whose total was added. */
  water: z.number(),
})
export type JsonImportResult = z.infer<typeof JsonImportResult>
