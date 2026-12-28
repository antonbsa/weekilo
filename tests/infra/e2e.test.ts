import { describe, expect, it } from "vitest"

import { checkoutPort, findFilterOfEverySpec } from "../../infra/scripts/e2e"

describe("checkoutPort", () => {
  const roots = ["/work/bodylog", "/work/trees/water", "/work/trees/goal"]

  it("gives each checkout and tier its own port, the same on every run", () => {
    const ports = roots.flatMap((root) => [
      checkoutPort("mocked", root),
      checkoutPort("real-api", root),
    ])

    expect(new Set(ports).size).toBe(ports.length)
    expect(checkoutPort("mocked", roots[0])).toBe(ports[0])
  })

  it("keeps the tiers in ranges of their own", () => {
    for (const root of roots) {
      expect(Math.floor(checkoutPort("mocked", root) / 5000)).toBe(4)
      expect(Math.floor(checkoutPort("real-api", root) / 5000)).toBe(5)
    }
  })
})

describe("findFilterOfEverySpec", () => {
  const find = (...args: string[]) =>
    findFilterOfEverySpec(
      ["node", "/work/trees/water-pace/node_modules/.bin/playwright", ...args],
      "/work/trees/water-pace",
    )

  it("finds a bare word that is in the checkout's path", () => {
    expect(find("test", "water")).toBe("water")
    expect(find("test", "--list", "Water")).toBe("Water")
    expect(find("test", "--trace=on", "water")).toBe("water")
    expect(find("test", "tests/e2e/goal.spec.ts", "pace")).toBe("pace")
  })

  it("accepts a path, another word and the value of a flag", () => {
    expect(find("test", "tests/e2e/water.spec.ts")).toBeUndefined()
    expect(find("test", "goal")).toBeUndefined()
    expect(find("test", "-g", "water")).toBeUndefined()
    expect(find("test", "--grep", "water", "--workers", "1")).toBeUndefined()
  })

  it("ignores a process that is not a test run, such as a worker", () => {
    expect(find("water")).toBeUndefined()
  })
})
