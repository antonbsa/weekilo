import type { QueryClient } from "@tanstack/react-query"
import { del, get, set } from "idb-keyval"

import { DEFAULT_REMINDER_TIME } from "@domain/reminder"
import { isValidWaterWindow } from "@domain/water"
import type { SessionUser, UpdateProfileRequest } from "@contracts/auth"
import {
  canSendWrites,
  isConfirmedSessionUser,
  updateProfile,
} from "@/api/auth"
import { createFallbackApiError, isNetworkError } from "@/api/client"
import { reportSyncError } from "@/api/client-errors"
import {
  invalidateMeasurementData,
  queryKeys,
  resetSessionCache,
} from "@/api/query-keys"
import { judge } from "@/lib/outbox-sync"
import {
  needsServerAnswer,
  ProfileQueue,
  type PendingProfile,
} from "@/lib/profile-queue"

const STORAGE_KEY = "weekilo-pending-profile"

/** The device's queue of profile edits made offline, stored apart from the query cache (ADR 0063). */
export const profileQueue = new ProfileQueue({
  clear: () => del(STORAGE_KEY),
  read: async () => (await get<PendingProfile>(STORAGE_KEY)) ?? null,
  write: (pending) => set(STORAGE_KEY, pending),
})

/** Resolves once the stored patch is in memory; reads and writes wait for it so they never run on an empty queue. */
export const profileQueueLoaded = profileQueue.load().catch(reportSyncError)

const WATER_FIELDS = [
  "waterEnabled",
  "waterTargetMl",
  "waterStopTime",
] satisfies (keyof UpdateProfileRequest)[]

/** Refreshes what other screens derive from the saved fields, once the server has them. */
async function refreshAffected(
  queryClient: QueryClient,
  saved: UpdateProfileRequest,
) {
  // The server picks the containers and today's water goes with the settings.
  if (WATER_FIELDS.some((field) => field in saved)) {
    await queryClient.invalidateQueries({ queryKey: queryKeys.water })
  }

  // BMI on every screen comes from the height.
  if ("heightCm" in saved) {
    await invalidateMeasurementData(queryClient)
  }
}

/** Shows `saved` as the signed-in user, except for fields changed since `before`: their own save is still on its way. */
function showSaved(
  queryClient: QueryClient,
  before: SessionUser,
  saved: SessionUser,
) {
  queryClient.setQueryData<SessionUser | null>(
    queryKeys.sessionUser,
    (cached) =>
      cached?.id === saved.id
        ? {
            ...saved,
            ...Object.fromEntries(
              Object.entries(cached).filter(
                ([field, value]) =>
                  value !== before[field as keyof SessionUser],
              ),
            ),
          }
        : cached,
  )
}

let inFlight: Promise<void> | null = null

async function send(queryClient: QueryClient, userId: string) {
  // As with the outbox: only a user the server confirmed may send, or drop, what is queued.
  if (!isConfirmedSessionUser(userId)) {
    return
  }

  await profileQueueLoaded

  const sent = profileQueue.getSnapshot()

  if (!sent) {
    return
  }

  if (sent.userId !== userId) {
    await profileQueue.clear()

    return
  }

  try {
    const user = await updateProfile(sent.patch)

    await profileQueue.settle(sent)
    queryClient.setQueryData(queryKeys.sessionUser, profileQueue.applyTo(user))

    await refreshAffected(queryClient, sent.patch)
  } catch (error) {
    const verdict = judge(error)

    if (verdict.kind !== "failed") {
      if (verdict.kind === "stop" && verdict.outcome === "unauthorized") {
        // The queue stays; the login screen counts what waits for the next sign-in.
        resetSessionCache(queryClient)
      }

      return
    }

    // The server's profile wins.
    await profileQueue.settle(sent)
    await queryClient.invalidateQueries({ queryKey: queryKeys.sessionUser })
  }

  // An edit made while this one was on its way has no other trigger until the next open, resume or reconnect.
  if (profileQueue.getSnapshot()) {
    await send(queryClient, userId)
  }
}

/** Sends the waiting profile edits of `userId`; runs never overlap. */
export function flushProfileQueue(queryClient: QueryClient, userId: string) {
  inFlight ??= send(queryClient, userId).finally(() => {
    inFlight = null
  })

  return inFlight
}

/** A refused send drops every field in it, so the Water window is checked before queueing. */
function assertWaterWindow(user: SessionUser) {
  if (
    user.waterEnabled &&
    user.waterStopTime !== null &&
    !isValidWaterWindow(
      user.reminderTime ?? DEFAULT_REMINDER_TIME,
      user.waterStopTime,
    )
  ) {
    throw createFallbackApiError("INVALID_WATER_WINDOW")
  }
}

/** Waits for the server to name `userId`, joining the session check already on its way; throws when it doesn't. */
async function requireConfirmedSession(
  queryClient: QueryClient,
  userId: string,
) {
  if (!isConfirmedSessionUser(userId)) {
    await queryClient.refetchQueries(
      { queryKey: queryKeys.sessionUser },
      { cancelRefetch: false },
    )
  }

  if (!canSendWrites(userId)) {
    throw createFallbackApiError("SAVE_PROFILE_FAILED")
  }
}

async function finishDirect(
  queryClient: QueryClient,
  before: SessionUser,
  update: UpdateProfileRequest,
  user: SessionUser,
) {
  showSaved(queryClient, before, user)
  await refreshAffected(queryClient, update)

  return user
}

/**
 * Saves profile fields. Offline, before the session is confirmed, or behind edits already queued, or after a network error, the edit is queued, applied to the cached user and sent on reconnect.
 * Turning Water on for the first time is never queued: it waits for the confirmation instead.
 * Updates the cached user, and resolves once what a direct save affects is fresh; a queued one refreshes it when sent.
 */
export async function saveProfile(
  queryClient: QueryClient,
  update: UpdateProfileRequest,
  signal?: AbortSignal,
): Promise<SessionUser> {
  await profileQueueLoaded

  const before = queryClient.getQueryData<SessionUser | null>(
    queryKeys.sessionUser,
  )

  if (!before) {
    throw new Error("No signed-in user to save the profile for")
  }

  if (needsServerAnswer(update, before)) {
    await requireConfirmedSession(queryClient, before.id)

    let user: SessionUser

    try {
      user = await updateProfile(update, signal)
    } catch (error) {
      throw isNetworkError(error)
        ? createFallbackApiError("SAVE_PROFILE_FAILED")
        : error
    }

    return finishDirect(queryClient, before, update, profileQueue.applyTo(user))
  }

  if (canSendWrites(before.id) && !profileQueue.getSnapshot()) {
    const user = await updateProfile(update, signal).catch((error) => {
      if (!isNetworkError(error)) {
        throw error
      }
    })

    if (user) {
      return finishDirect(queryClient, before, update, user)
    }
  }

  const next = { ...before, ...update }

  assertWaterWindow(next)
  await profileQueue.queue(before.id, update)
  showSaved(queryClient, before, next)

  if (navigator.onLine) {
    flushProfileQueue(queryClient, before.id).catch(reportSyncError)
  }

  return next
}
