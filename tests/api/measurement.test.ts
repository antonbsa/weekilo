import { describe, expect, it } from "vitest"

import type { Measurement } from "../../contracts/measurements"
import { calculateDerivedValues } from "../../domain/measurement"

const HEIGHT_CM = 168

describe("calculateDerivedValues", () => {
  it("computes body fat mass and muscle mass when percentages are present", () => {
    const measurement = createMeasurement({
      weightKg: 72.9,
      bodyFatPercentage: 14.46,
      musclePercentage: 43.72,
    })

    expect(calculateDerivedValues(measurement, HEIGHT_CM)).toEqual({
      bmi: 25.83,
      bodyFatKg: 10.54,
      muscleKg: 31.87,
    })
  })

  it("returns null derived masses when optional percentages are missing", () => {
    const measurement = createMeasurement({
      weightKg: 72.9,
      bodyFatPercentage: null,
      musclePercentage: null,
    })

    expect(calculateDerivedValues(measurement, HEIGHT_CM)).toEqual({
      bmi: 25.83,
      bodyFatKg: null,
      muscleKg: null,
    })
  })
})

function createMeasurement(input: {
  bodyFatPercentage: number | null
  musclePercentage: number | null
  weightKg: number
}): Measurement {
  return {
    id: "measurement-1",
    date: "2026-06-09",
    weightKg: input.weightKg,
    bodyFatPercentage: input.bodyFatPercentage,
    musclePercentage: input.musclePercentage,
    restingMetabolismKcal: null,
    waistCm: null,
    sleepHours: null,
    disposition: null,
    energy: null,
    alcohol: null,
    offProtocol: null,
    sick: null,
    jointPain: {},
    notes: null,
    createdAt: "2026-06-09T12:00:00.000Z",
    updatedAt: "2026-06-09T12:00:00.000Z",
  }
}
