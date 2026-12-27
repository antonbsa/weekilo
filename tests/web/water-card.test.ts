import { describe, expect, it } from "vitest"

import { buildWaterCard } from "../../apps/web/src/routes/home/lib/water-card"
import type { WaterContainer } from "../../contracts/water"

const bottle: WaterContainer = {
  id: "bottle",
  name: "Bottle",
  capacityMl: 500,
  isDefault: true,
}
const glass: WaterContainer = {
  id: "glass",
  name: "Glass",
  capacityMl: 250,
  isDefault: false,
}
const jug: WaterContainer = {
  id: "jug",
  name: "Jug",
  capacityMl: 1100,
  isDefault: false,
}

// Window 07:00–21:00 (840 min), target 2,800 ml: 200 ml expected per hour.
function card(totalMl: number, time: string, containers = [bottle]) {
  const [hours, minutes] = time.split(":").map(Number)

  return buildWaterCard({
    containers,
    nowMinutes: hours * 60 + minutes,
    startTime: "07:00",
    stopTime: "21:00",
    targetMl: 2800,
    totalMl,
  })
}

describe("buildWaterCard containers", () => {
  it("splits the default container from the rest, by capacity", () => {
    const { defaultContainer, otherContainers } = card(0, "08:00", [
      jug,
      glass,
      bottle,
    ])

    expect(defaultContainer?.id).toBe("bottle")
    expect(otherContainers.map((container) => container.id)).toEqual([
      "glass",
      "jug",
    ])
  })

  it("has no other containers when there is only the default", () => {
    expect(card(0, "08:00").otherContainers).toEqual([])
  })
})

describe("buildWaterCard glass", () => {
  it("fills in proportion to the target and clamps above it", () => {
    expect(card(700, "12:00").fillRatio).toBe(0.25)
    expect(card(3500, "12:00").fillRatio).toBe(1)
  })

  it("puts the expected mark at the share of the window elapsed, 0 before it starts", () => {
    expect(card(0, "14:00").expectedRatio).toBe(0.5)
    expect(card(0, "06:00").expectedRatio).toBe(0)
    expect(card(0, "23:00").expectedRatio).toBe(1)
  })

  it("rounds the ideal amount to whole ml", () => {
    expect(card(0, "12:00").idealMl).toBe(1000)
    expect(card(0, "12:01").idealMl).toBe(1003)
    expect(card(0, "12:02").idealMl).toBe(1007)
  })
})

describe("buildWaterCard pace", () => {
  it("is behind by the shortfall in ml", () => {
    const { pace } = card(250, "12:00")

    expect(pace).toMatchObject({
      state: "behind",
      shortfallMl: 750,
    })
  })
})
