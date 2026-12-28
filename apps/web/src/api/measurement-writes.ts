import type { QueryClient } from "@tanstack/react-query"

import { isNetworkError } from "@/api/client"
import {
  deleteMeasurement,
  getMeasurementByDate,
  saveMeasurementByDate,
} from "@/api/measurements"
import {
  cacheRecord,
  queueDelete,
  queueSave,
  shouldQueueWrite,
} from "@/api/outbox-store"
import { invalidateMeasurementData, queryKeys } from "@/api/query-keys"
import type {
  Measurement,
  MeasurementInput,
  MeasurementLookup,
} from "@contracts/measurements"

/** How a write ended: sent to the server, or kept in the outbox to sync later. */
export type WriteResult = "queued" | "sent"

/** Awaits fresh data for what Home reads, so it never mounts on pre-write cache; failed refetches don't throw. */
async function refreshHomeData(queryClient: QueryClient) {
  // Invalidation refetches only active queries; Home's queries are inactive while Entry is open.
  await Promise.all([
    invalidateMeasurementData(queryClient),
    ...[queryKeys.dashboard, queryKeys.sevenDays].map((queryKey) =>
      queryClient.refetchQueries({ exact: true, queryKey, type: "inactive" }),
    ),
  ])
}

/**
 * Runs a direct write, or queues it when the device is offline, the session is not confirmed yet, the date already has a queued change that a direct write would overtake, or the connection drops mid-request.
 * A direct write resolves once Home's data is fresh.
 * `send` calls `sending` right before the request that writes, so a queued change knows the server may already have it, and resolves with the date's record after the write.
 */
async function write(
  queryClient: QueryClient,
  date: string,
  send: (sending: () => void) => Promise<Measurement | null>,
  queue: (maybeSent: boolean) => Promise<void>,
): Promise<WriteResult> {
  if (shouldQueueWrite(queryClient, date)) {
    await queue(false)

    return "queued"
  }

  let maybeSent = false
  let measurement: Measurement | null

  try {
    measurement = await send(() => {
      maybeSent = true
    })
  } catch (error) {
    // A device that still reported online lost the connection under the request.
    if (!isNetworkError(error)) {
      throw error
    }

    await queue(maybeSent)

    return "queued"
  }

  cacheRecord(queryClient, date, measurement)
  await refreshHomeData(queryClient)

  return "sent"
}

/** Saves the record of a date. */
export function saveMeasurementOfDate(
  queryClient: QueryClient,
  date: string,
  input: MeasurementInput,
): Promise<WriteResult> {
  return write(
    queryClient,
    date,
    async (sending) => {
      sending()

      return saveMeasurementByDate(date, input)
    },
    (maybeSent) => queueSave(queryClient, date, input, maybeSent),
  )
}

/** Deletes the record of a date; a date with no record on the server has nothing to send. */
export function deleteMeasurementOfDate(
  queryClient: QueryClient,
  date: string,
): Promise<WriteResult> {
  return write(
    queryClient,
    date,
    async (sending) => {
      const id = await recordIdOf(queryClient, date)

      if (id !== undefined) {
        sending()
        await deleteMeasurement(id)
      }

      return null
    },
    (maybeSent) => queueDelete(queryClient, date, maybeSent),
  )
}

/** The server's id for the date's record: the cached one, else a lookup. */
async function recordIdOf(queryClient: QueryClient, date: string) {
  const cached = queryClient.getQueryData<MeasurementLookup | null>(
    queryKeys.measurementByDate(date),
  )

  return (cached ?? (await getMeasurementByDate(date)))?.item.id
}
