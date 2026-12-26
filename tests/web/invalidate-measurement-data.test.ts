import { QueryClient, QueryObserver } from "@tanstack/react-query"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  invalidateMeasurementData,
  queryKeys,
} from "../../apps/web/src/api/query-keys"

const api = vi.hoisted(() => ({ getTrends: vi.fn() }))

vi.mock("../../apps/web/src/api/trends", () => api)

const BEFORE = { points: ["before the write"] }
const AFTER = { points: ["after the write"] }

describe("invalidateMeasurementData", () => {
  beforeEach(() => vi.resetAllMocks())

  it.each([
    ["with a stored history", BEFORE],
    ["on its first load", undefined],
  ])(
    "replaces a history request sent before the write, %s",
    async (_, stored) => {
      const queryClient = new QueryClient()
      let answerOld: (value: unknown) => void = () => undefined

      api.getTrends
        .mockReturnValueOnce(
          new Promise((resolve) => {
            answerOld = resolve
          }),
        )
        .mockResolvedValue(AFTER)

      if (stored) {
        queryClient.setQueryData(queryKeys.trends, stored, { updatedAt: 1 })
      }

      const options = { queryFn: api.getTrends, queryKey: queryKeys.trends }
      const entry = new QueryObserver(queryClient, options)
      const leave = entry.subscribe(() => undefined)

      // Entry pauses the query while it writes.
      entry.setOptions({ ...options, enabled: false })
      await invalidateMeasurementData(queryClient)
      answerOld(BEFORE)

      await vi.waitFor(() =>
        expect(queryClient.getQueryData(queryKeys.trends)).toEqual(AFTER),
      )
      leave()
    },
  )

  it("loads no history that no screen has asked for", async () => {
    await invalidateMeasurementData(new QueryClient())

    expect(api.getTrends).not.toHaveBeenCalled()
  })
})
