import { afterEach, describe, expect, it, vi } from "vitest"

import {
  getTrendMetricChoice,
  getTrendPeriod,
  saveTrendMetricChoice,
  saveTrendPeriod,
} from "../../apps/web/src/lib/trend-view"

function stubStorage(storage: Partial<Storage>) {
  vi.stubGlobal("window", { localStorage: storage })
}

function throwingStorage() {
  const fail = () => {
    throw new Error("storage blocked")
  }

  return { getItem: fail, setItem: fail }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("trend view", () => {
  it("reads back what was saved, for line and event metrics", () => {
    const stored = new Map<string, string>()

    stubStorage({
      getItem: (key) => stored.get(key) ?? null,
      setItem: (key, value) => {
        stored.set(key, value)
      },
    })

    for (const metric of ["sleepHours", "alcohol"] as const) {
      saveTrendMetricChoice(metric)
      expect(getTrendMetricChoice()).toBe(metric)
    }

    saveTrendPeriod("365")
    expect(getTrendPeriod("30")).toBe("365")
  })

  it("falls back to weight and the screen's period for a missing or unknown value", () => {
    for (const value of [null, "bmi"]) {
      stubStorage({ getItem: () => value })

      expect(getTrendMetricChoice()).toBe("weightKg")
      expect(getTrendPeriod("30")).toBe("30")
      expect(getTrendPeriod("90")).toBe("90")
    }
  })

  it("survives blocked storage", () => {
    stubStorage(throwingStorage())

    expect(getTrendMetricChoice()).toBe("weightKg")
    expect(getTrendPeriod("90")).toBe("90")
    expect(() => saveTrendMetricChoice("waistCm")).not.toThrow()
    expect(() => saveTrendPeriod("14")).not.toThrow()
  })
})
