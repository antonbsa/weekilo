import type { MeasurementInput } from "@contracts/measurements"

/** What a request writes to a date: a save's values, or null for a delete. */
export type SentChange = MeasurementInput | null

/** Why a change stopped syncing: the server's record moved on, or the API refused the values. */
export type OutboxFailure = "conflict" | "rejected"

type EntryOfDate = {
  /** The `updatedAt` of the server record the change was made on; null when the date had none or it was not cached. */
  baseUpdatedAt: string | null
  date: string
  /** Error code of a rejection, for the failed state's text. */
  errorCode?: string
  failure?: OutboxFailure
  /** The server record the change is based on, when the date had one cached. */
  id?: string
  status: "failed" | "pending"
  /** Changes of the date a request may have carried to the server with no answer back. */
  unanswered?: SentChange[]
  userId: string
}

export type OutboxSave = EntryOfDate & { input: MeasurementInput; op: "put" }
export type OutboxDelete = EntryOfDate & { op: "delete" }

/** One offline change, keyed by date so the one-record-per-date rule holds (ADR 0063). */
export type OutboxEntry = OutboxDelete | OutboxSave

/** The server's record a change is made on, as the cache last saw it. */
export type OutboxBase = { id: string; updatedAt: string }

export type OutboxStorage = {
  clear: () => Promise<void>
  readAll: () => Promise<OutboxEntry[]>
  remove: (date: string) => Promise<void>
  write: (entry: OutboxEntry) => Promise<void>
}

const EMPTY: readonly OutboxEntry[] = []

/** The last sync run that ended "done" after sending changes: how many, and when. */
export type LastSync = { at: number; sent: number }

const changeOf = (entry: OutboxEntry): SentChange =>
  entry.op === "delete" ? null : entry.input

function without(
  unanswered: SentChange[] | undefined,
  change: SentChange,
): SentChange[] {
  const same = JSON.stringify(change)

  return (unanswered ?? []).filter((sent) => JSON.stringify(sent) !== same)
}

const withSent = (
  unanswered: SentChange[] | undefined,
  change: SentChange,
): SentChange[] => [...without(unanswered, change), change]

/** The offline write queue: one entry per date, mirrored to `storage` and observable by the screens. */
export class Outbox {
  private byDate = new Map<string, OutboxEntry>()
  private lastSyncRecord: LastSync | null = null
  private listeners = new Set<() => void>()
  private snapshot: readonly OutboxEntry[] = EMPTY
  private storage: OutboxStorage
  private syncing = false

  constructor(storage: OutboxStorage) {
    this.storage = storage
  }

  /** Reads the stored entries; call once on app start. */
  async load() {
    const entries = await this.storage.readAll()

    this.byDate = new Map(entries.map((entry) => [entry.date, entry]))
    this.publish()
  }

  /** Stable between changes, as `useSyncExternalStore` requires. */
  getSnapshot = (): readonly OutboxEntry[] => this.snapshot

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)

    return () => {
      this.listeners.delete(listener)
    }
  }

  get isSyncing() {
    return this.syncing
  }

  get lastSync() {
    return this.lastSyncRecord
  }

  /** `lastSync` lands in the same publish as the end of the run, so the UI never sees a gap between Syncing and Synced. */
  setSyncing(syncing: boolean, lastSync?: LastSync) {
    this.syncing = syncing

    if (lastSync) {
      this.lastSyncRecord = lastSync
    }

    this.publish()
  }

  get(date: string): OutboxEntry | undefined {
    return this.byDate.get(date)
  }

  /**
   * A save replaces the date's entry; the base stays that of the first offline edit, since the server's record has not been seen to change.
   * `maybeSent` says a direct request already carried the save and got no answer.
   */
  async queueSave(
    userId: string,
    date: string,
    input: MeasurementInput,
    base: OutboxBase | null,
    maybeSent = false,
  ) {
    const existing = this.ownEntry(userId, date)
    const kept = existing?.status === "pending" ? existing : null

    await this.put({
      baseUpdatedAt: kept ? kept.baseUpdatedAt : (base?.updatedAt ?? null),
      date,
      id: kept ? kept.id : base?.id,
      input,
      op: "put",
      status: "pending",
      unanswered: maybeSent
        ? withSent(existing?.unanswered, input)
        : existing?.unanswered,
      userId,
    })
  }

  /**
   * A delete of a date that was never sent removes its entry; otherwise it replaces it.
   * Never sent means no base record and no request left unanswered; `maybeSent` says a direct delete was one (ADR 0063).
   */
  async queueDelete(
    userId: string,
    date: string,
    base: OutboxBase | null,
    maybeSent = false,
  ) {
    const existing = this.ownEntry(userId, date)
    const kept = existing?.status === "pending" ? existing : null
    const id = kept ? kept.id : base?.id
    const baseUpdatedAt = kept ? kept.baseUpdatedAt : (base?.updatedAt ?? null)
    const unanswered = maybeSent
      ? withSent(existing?.unanswered, null)
      : existing?.unanswered

    if ((id === undefined || baseUpdatedAt === null) && !unanswered) {
      await this.discard(date)

      return
    }

    await this.put({
      baseUpdatedAt,
      date,
      id,
      op: "delete",
      status: "pending",
      unanswered,
      userId,
    })
  }

  /** Records, before the request leaves, that the entry's change may reach the server; returns the entry as stored. */
  async markSent(entry: OutboxEntry): Promise<OutboxEntry> {
    const marked = {
      ...entry,
      unanswered: withSent(entry.unanswered, changeOf(entry)),
    }

    await this.put(marked)

    return marked
  }

  /**
   * Takes back the mark of a request the server refused, since a refusal is an answer; `unsent` is the entry from before `markSent`.
   * A change an earlier request also carried without an answer stays.
   */
  async unmarkRefused(unsent: OutboxEntry) {
    const entry = this.byDate.get(unsent.date)
    const change = changeOf(unsent)
    const wasUnanswered =
      without(unsent.unanswered, change).length <
      (unsent.unanswered?.length ?? 0)

    if (!entry || wasUnanswered) {
      return
    }

    const rest = without(entry.unanswered, change)

    await this.put({ ...entry, unanswered: rest.length > 0 ? rest : undefined })
  }

  async markFailed(date: string, failure: OutboxFailure, errorCode?: string) {
    const entry = this.byDate.get(date)

    if (entry) {
      await this.put({ ...entry, errorCode, failure, status: "failed" })
    }
  }

  /** Puts a failed entry back in the queue on top of the server record as it is now. */
  async retry(date: string, base: OutboxBase | null) {
    const entry = this.byDate.get(date)

    if (entry) {
      await this.put({
        ...entry,
        baseUpdatedAt: base?.updatedAt ?? null,
        errorCode: undefined,
        failure: undefined,
        id: base?.id,
        status: "pending",
        unanswered: undefined,
      })
    }
  }

  /** Moves a queued entry onto the server record its predecessor just produced. */
  async rebase(date: string, base: OutboxBase | null) {
    const entry = this.byDate.get(date)

    if (entry) {
      await this.put({
        ...entry,
        baseUpdatedAt: base?.updatedAt ?? null,
        id: base?.id,
        unanswered: undefined,
      })
    }
  }

  async discard(date: string) {
    if (this.byDate.delete(date)) {
      this.publish()
    }

    await this.storage.remove(date)
  }

  /** Drops the entries made by anyone but `userId`, who just signed in. */
  async discardOtherUsers(userId: string) {
    for (const entry of [...this.byDate.values()]) {
      if (entry.userId !== userId) {
        await this.discard(entry.date)
      }
    }
  }

  async clear() {
    this.byDate.clear()
    this.publish()
    await this.storage.clear()
  }

  private ownEntry(userId: string, date: string) {
    const entry = this.byDate.get(date)

    return entry?.userId === userId ? entry : undefined
  }

  private async put(entry: OutboxEntry) {
    this.byDate.set(entry.date, entry)
    this.publish()
    await this.storage.write(entry)
  }

  private publish() {
    this.snapshot = [...this.byDate.values()].sort((a, b) =>
      a.date.localeCompare(b.date),
    )

    for (const listener of this.listeners) {
      listener()
    }
  }
}
