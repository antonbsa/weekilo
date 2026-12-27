import { QueryClient, QueryObserver } from "@tanstack/react-query"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { SessionUser, UpdateProfileRequest } from "../../contracts/auth"
import {
  flushProfileQueue,
  profileQueue,
  saveProfile,
} from "../../apps/web/src/api/profile-queue-store"
import { queryKeys } from "../../apps/web/src/api/query-keys"
import { ApiError, type ApiErrorBody } from "../../infra/errors"

const auth = vi.hoisted(() => ({
  canSendWrites: vi.fn(),
  isConfirmedSessionUser: vi.fn(),
  updateProfile: vi.fn(),
}))

vi.mock("../../apps/web/src/api/auth", () => auth)
// Node has no IndexedDB.
vi.mock("idb-keyval", () => ({
  del: async () => undefined,
  get: async () => undefined,
  set: async () => undefined,
}))

const user = { heightCm: 170, id: "u1", language: "en" } as SessionUser
const edited = { ...user, heightCm: 180 }

let queryClient: QueryClient

const sessionUser = () => queryClient.getQueryData(queryKeys.sessionUser)

beforeEach(async () => {
  vi.resetAllMocks()
  vi.stubGlobal("navigator", { onLine: true })
  auth.canSendWrites.mockReturnValue(true)
  auth.isConfirmedSessionUser.mockReturnValue(true)
  await profileQueue.clear()
  queryClient = new QueryClient()
  queryClient.setQueryData(queryKeys.sessionUser, edited)
})

describe("flushProfileQueue, when the server doesn't take the edit", () => {
  const refusal = (statusCode: ApiErrorBody["statusCode"]) =>
    new ApiError({
      action: "",
      code: "INVALID_PROFILE_INPUT",
      message: "",
      name: "ValidationError",
      statusCode,
    })

  beforeEach(() => profileQueue.queue("u1", { heightCm: 180 }))

  it("keeps the edit and shows sign-in on a 401", async () => {
    auth.updateProfile.mockRejectedValue(refusal(401))
    await flushProfileQueue(queryClient, "u1")

    expect(profileQueue.getSnapshot()?.patch).toEqual({ heightCm: 180 })
    expect(sessionUser()).toBeNull()
  })

  it("drops the edit and asks for the server's profile on another 4xx", async () => {
    auth.updateProfile.mockRejectedValue(refusal(400))
    await flushProfileQueue(queryClient, "u1")

    expect(profileQueue.getSnapshot()).toBeNull()
    expect(
      queryClient.getQueryState(queryKeys.sessionUser)?.isInvalidated,
    ).toBe(true)
  })

  it.each([
    ["another field", { language: "es" as const }, { heightCm: 170 }],
    ["the refused field again", { heightCm: 175 }, {}],
  ])(
    "sends an edit of %s made while the refused one was on its way",
    async (_name, update, serverValues) => {
      auth.updateProfile
        .mockImplementationOnce(async () => {
          await saveProfile(queryClient, update)
          throw refusal(400)
        })
        .mockImplementation(async (patch) => ({ ...user, ...patch }))
      await flushProfileQueue(queryClient, "u1")

      expect(auth.updateProfile.mock.calls).toEqual([
        [{ heightCm: 180 }],
        [update],
      ])
      expect(sessionUser()).toMatchObject({ ...update, ...serverValues })
      expect(profileQueue.getSnapshot()).toBeNull()
    },
  )

  it.each([
    ["a 5xx", refusal(503)],
    ["a network error", new TypeError("Failed to fetch")],
  ])("keeps the edit and the session on %s", async (_name, error) => {
    auth.updateProfile.mockRejectedValue(error)
    await flushProfileQueue(queryClient, "u1")

    expect(profileQueue.getSnapshot()?.patch).toEqual({ heightCm: 180 })
    expect(sessionUser()).toEqual(edited)
  })
})

describe("saveProfile", () => {
  const affected = {
    dashboard: queryKeys.dashboard,
    measurements: queryKeys.sevenDays,
    water: queryKeys.waterContainers,
  }
  const refreshed = () =>
    Object.entries(affected)
      .filter(
        ([, queryKey]) => queryClient.getQueryState(queryKey)?.isInvalidated,
      )
      .map(([name]) => name)

  beforeEach(() => {
    queryClient.setQueryData(queryKeys.sessionUser, user)
    Object.values(affected).forEach((queryKey) =>
      queryClient.setQueryData(queryKey, []),
    )
    auth.updateProfile.mockImplementation(async (update) => ({
      ...user,
      ...update,
    }))
  })

  const cases = [
    [{ heightCm: 180 }, ["dashboard", "measurements"]],
    [{ waterEnabled: false }, ["water"]],
    [{ waterStopTime: "22:00" }, ["water"]],
    [{ language: "es" as const }, []],
  ] satisfies [UpdateProfileRequest, string[]][]

  it.each(cases)(
    "refreshes what %o affects, saved directly",
    async (...args) => {
      const [update, expected] = args

      await saveProfile(queryClient, update)

      expect(refreshed()).toEqual(expected)
      expect(sessionUser()).toMatchObject(update)
    },
  )

  it.each(cases)(
    "refreshes what %o affects, once sent from the queue",
    async (...args) => {
      const [update, expected] = args

      auth.canSendWrites.mockReturnValue(false)
      vi.stubGlobal("navigator", { onLine: false })
      await saveProfile(queryClient, update)

      expect(refreshed()).toEqual([])
      expect(sessionUser()).toMatchObject(update)

      await flushProfileQueue(queryClient, "u1")

      expect(refreshed()).toEqual(expected)
    },
  )

  it("resolves only when the measurement queries are fresh", async () => {
    let answer: (value: unknown) => void = () => {}
    const observer = new QueryObserver(queryClient, {
      queryFn: () =>
        new Promise((resolve) => {
          answer = resolve
        }),
      queryKey: queryKeys.dashboard,
      staleTime: Infinity,
    })
    const unsubscribe = observer.subscribe(() => undefined)
    let isSaved = false
    const saved = saveProfile(queryClient, { heightCm: 180 }).then(() => {
      isSaved = true
    })

    await vi.waitFor(() =>
      expect(queryClient.isFetching({ queryKey: queryKeys.dashboard })).toBe(1),
    )
    await new Promise((resolve) => setTimeout(resolve))
    expect(isSaved).toBe(false)

    answer({})
    await saved
    unsubscribe()
  })

  it("keeps a field edited on screen while the save was on its way", async () => {
    auth.updateProfile.mockImplementation(async (update) => {
      queryClient.setQueryData(queryKeys.sessionUser, {
        ...user,
        language: "es",
      })

      return { ...user, ...update }
    })
    await saveProfile(queryClient, { heightCm: 180 })

    expect(sessionUser()).toMatchObject({ heightCm: 180, language: "es" })
  })

  it("leaves a session that ended meanwhile signed out", async () => {
    auth.updateProfile.mockImplementation(async (update) => {
      queryClient.setQueryData(queryKeys.sessionUser, null)

      return { ...user, ...update }
    })
    await saveProfile(queryClient, { heightCm: 180 })

    expect(sessionUser()).toBeNull()
  })
})
