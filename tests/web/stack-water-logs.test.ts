import { describe, expect, it } from "vitest"

import { stackWaterLogs } from "../../apps/web/src/routes/home/lib/stack-water-logs"

const log = (
  id: string,
  time: string,
  containerName: string | null = "Bottle",
  amountMl = 500,
) => ({
  amountMl,
  containerName,
  date: "2026-06-12",
  id,
  loggedAt: `2026-06-12T${time}Z`,
})

const summarize = (logs: ReturnType<typeof log>[]) =>
  stackWaterLogs(logs).map((stack) => [
    stack.log.id,
    stack.count,
    stack.totalMl,
  ])

describe("stackWaterLogs", () => {
  it("stacks one minute's logs of a container under the first one given", () => {
    expect(
      summarize([
        log("c", "11:00:59.000"),
        log("other", "11:00:30.000", "Glass"),
        log("b", "11:00:00.000"),
        log("a", "10:59:59.999"),
      ]),
    ).toEqual([
      ["c", 2, 1000],
      ["other", 1, 500],
      ["a", 1, 500],
    ])
  })

  it("keeps different amounts apart", () => {
    expect(
      summarize([
        log("b", "11:00:00.000", null, 100),
        log("a", "11:00:00.000", null, 200),
      ]),
    ).toEqual([
      ["b", 1, 100],
      ["a", 1, 200],
    ])
  })

  it("treats a log without a recorded container as another amount", () => {
    const old = { ...log("a", "11:00:00.000"), containerName: undefined }

    expect(
      stackWaterLogs([log("b", "11:00:00.000", null), old]).map(
        (stack) => stack.count,
      ),
    ).toEqual([2])
  })
})
