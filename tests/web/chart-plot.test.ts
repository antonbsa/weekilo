import { describe, expect, it } from "vitest"

import { getNearestPoint, getPlot } from "@/lib/chart-plot"

const mark = (x: number, y: number) => ({
  day: 0,
  key: `${x}-${y}`,
  opacity: 1,
  value: 0,
  x,
  y,
})

describe("getPlot", () => {
  const plot = getPlot({
    height: 100,
    margin: { bottom: 20, left: 30, right: 10, top: 10 },
    pad: 5,
    width: 200,
  })

  it("places fractions inside the margins and the pad, with 1 at the top", () => {
    expect([plot.x(0), plot.x(1)]).toEqual([35, 185])
    expect([plot.y(0), plot.y(1)]).toEqual([75, 15])
  })

  it("joins marks into the points of a polyline", () => {
    expect(plot.toPolyline([mark(0, 0), mark(1, 1)])).toBe("35,75 185,15")
  })
})

describe("getNearestPoint", () => {
  const toX = (x: number) => x

  it("snaps to the closest point, past the ends too", () => {
    expect(getNearestPoint([10, 20, 40], toX, 28)).toBe(20)
    expect(getNearestPoint([10, 20, 40], toX, 31)).toBe(40)
    expect(getNearestPoint([10, 20, 40], toX, -100)).toBe(10)
  })

  it("has none without points", () => {
    expect(getNearestPoint([], toX, 5)).toBeNull()
  })
})
