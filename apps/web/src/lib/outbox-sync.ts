import { ApiError } from "@errors"
import { normalizeNotes } from "@domain/measurement"
import type {
  JointKey,
  Measurement,
  MeasurementInput,
} from "@contracts/measurements"
import type { Outbox, OutboxEntry } from "@/lib/outbox"
import { measurementFromEntry } from "@/lib/outbox-overlay"

/** The API calls a sync makes; injected so the policy runs without a network. */
export type SyncGateway = {
  /** The date's current record, or null when it has none. */
  read: (date: string) => Promise<Measurement | null>
  remove: (id: string) => Promise<void>
  save: (date: string, input: MeasurementInput) => Promise<Measurement>
}

export type SyncHooks = {
  /** A change reached the server: `measurement` is its answer, or null for a record that is gone. */
  onSent?: (entry: OutboxEntry, measurement: Measurement | null) => void
}

/** `unauthorized` and `retry-later` stop the run with the rest of the queue kept; the next open, resume or reconnect tries again. */
export type SyncOutcome = "done" | "retry-later" | "unauthorized"

export type Verdict =
  | { kind: "sent"; measurement: Measurement | null }
  | { kind: "failed"; failure: "conflict" | "rejected"; errorCode?: string }
  | { kind: "stop"; outcome: Exclude<SyncOutcome, "done"> }

/** How a failed request decides the entry's fate (ADR 0063): 401 stops and waits, other 4xx fail for good, network errors and 5xx stay pending. */
export function judge(error: unknown): Verdict {
  if (error instanceof ApiError) {
    if (error.statusCode === 401) {
      return { kind: "stop", outcome: "unauthorized" }
    }

    if (error.statusCode >= 400 && error.statusCode < 500) {
      return { errorCode: error.code, failure: "rejected", kind: "failed" }
    }
  }

  return { kind: "stop", outcome: "retry-later" }
}

/** Whether the server's record changed after the offline edit, or exists where the edit knew of none; the server wins unless this device's own request did it. */
function conflicts(entry: OutboxEntry, current: Measurement | null): boolean {
  return (current?.updatedAt ?? null) !== entry.baseUpdatedAt
}

/** Whether the server's record holds these values, as it does when a save was applied but its answer never arrived. */
function holdsValuesOf(
  entry: OutboxEntry,
  input: MeasurementInput,
  current: Measurement,
): boolean {
  const { jointPain, notes, ...values } = measurementFromEntry(
    { ...entry, input },
    current,
  )
  const joints = Object.entries(jointPain)

  return (
    Object.entries(values).every(
      ([field, value]) => current[field as keyof typeof values] === value,
    ) &&
    (notes === null ? null : normalizeNotes(notes)) === current.notes &&
    joints.length === Object.keys(current.jointPain).length &&
    joints.every(
      ([joint, level]) => current.jointPain[joint as JointKey] === level,
    )
  )
}

/** Whether the server's state is what an unanswered request of this device left, so it is not another device's change. */
function leftByOwnRequest(
  entry: OutboxEntry,
  current: Measurement | null,
): boolean {
  return (entry.unanswered ?? []).some((sent) =>
    sent === null
      ? current === null
      : current !== null && holdsValuesOf(entry, sent, current),
  )
}

/** A 401 or any other 4xx says the request changed nothing; after a network error or a 5xx it may have. */
function isRefusal(verdict: Verdict): boolean {
  return verdict.kind === "failed"
    ? verdict.failure === "rejected"
    : verdict.kind === "stop" && verdict.outcome === "unauthorized"
}

/** Sends one entry; `superseded` when `beforeSend` finds it replaced or dropped, so nothing is written. */
async function sendOne(
  entry: OutboxEntry,
  gateway: SyncGateway,
  beforeSend: () => Promise<boolean>,
): Promise<Verdict | { kind: "superseded" }> {
  try {
    const current = await gateway.read(entry.date)

    // A delete of a record that is already gone is done.
    if (entry.op === "delete" && current === null) {
      return { kind: "sent", measurement: null }
    }

    if (conflicts(entry, current)) {
      if (
        entry.op === "put" &&
        current &&
        holdsValuesOf(entry, entry.input as MeasurementInput, current)
      ) {
        return { kind: "sent", measurement: current }
      }

      if (!leftByOwnRequest(entry, current)) {
        return { failure: "conflict", kind: "failed" }
      }
    }

    if (!(await beforeSend())) {
      return { kind: "superseded" }
    }

    if (entry.op === "delete") {
      // The record read just now: the entry may not know the id of one its own unanswered save created.
      await gateway.remove((current as Measurement).id)

      return { kind: "sent", measurement: null }
    }

    const measurement = await gateway.save(
      entry.date,
      entry.input as MeasurementInput,
    )

    return { kind: "sent", measurement }
  } catch (error) {
    if (
      entry.op === "delete" &&
      error instanceof ApiError &&
      error.statusCode === 404
    ) {
      return { kind: "sent", measurement: null }
    }

    return judge(error)
  }
}

/**
 * Builds the sync: pending entries of `userId` go out one by one, oldest date first, and the run never overlaps itself.
 * A call made while a run is in flight makes that run pass over the queue once more, so a change queued meanwhile does not wait for the next trigger.
 */
export function createOutboxSync(outbox: Outbox, gateway: SyncGateway) {
  let inFlight: Promise<SyncOutcome> | null = null
  let passAgain = false

  async function run(userId: string, hooks: SyncHooks): Promise<SyncOutcome> {
    outbox.setSyncing(true)

    let sent = 0
    let outcome: SyncOutcome = "retry-later"

    try {
      do {
        passAgain = false

        for (const { date } of outbox.getSnapshot()) {
          // Read the date's entry at its turn: an earlier send may have given time to replace or drop it.
          const queued = outbox.get(date)

          if (queued?.userId !== userId || queued.status !== "pending") {
            continue
          }

          let entry: OutboxEntry = queued
          let unsent: OutboxEntry | undefined

          const verdict = await sendOne(entry, gateway, async () => {
            if (outbox.get(date) !== entry) {
              return false
            }

            unsent = entry
            entry = await outbox.markSent(entry)

            return true
          })

          if (verdict.kind === "superseded") {
            passAgain = true
            continue
          }

          // A failure belongs to the values sent; a newer edit made meanwhile still gets its own try.
          if (verdict.kind === "failed" && outbox.get(date) === entry) {
            await outbox.markFailed(date, verdict.failure, verdict.errorCode)
          }

          if (unsent && isRefusal(verdict)) {
            await outbox.unmarkRefused(unsent)
          }

          if (verdict.kind === "stop") {
            outcome = verdict.outcome

            return outcome
          }

          if (verdict.kind === "failed") {
            continue
          }

          // An entry replaced while it was in flight is a newer edit: it stays queued, on top of what the server now holds.
          if (outbox.get(entry.date) === entry) {
            await outbox.discard(entry.date)
          } else {
            await outbox.rebase(
              entry.date,
              verdict.measurement && {
                id: verdict.measurement.id,
                updatedAt: verdict.measurement.updatedAt,
              },
            )
          }

          sent += 1
          hooks.onSent?.(entry, verdict.measurement)
        }
      } while (passAgain)

      outcome = "done"

      return outcome
    } finally {
      outbox.setSyncing(
        false,
        outcome === "done" && sent > 0 ? { at: Date.now(), sent } : undefined,
      )
    }
  }

  return function sync(
    userId: string,
    hooks: SyncHooks = {},
  ): Promise<SyncOutcome> {
    if (inFlight) {
      passAgain = true

      return inFlight
    }

    inFlight = run(userId, hooks).finally(() => {
      inFlight = null
    })

    return inFlight
  }
}
