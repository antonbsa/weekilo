/** What a build leaves on the device for a person with every kind of change waiting to sync, by IndexedDB store and key. */
export type StoredQueues = {
  default: {
    "weekilo-pending-profile": {
      patch: Record<string, unknown>
      userId: string
    }
  }
  "weekilo-outbox": Record<string, Record<string, unknown>>
  "weekilo-water-queue": Record<string, Record<string, unknown>>
}

const input = {
  alcohol: 2,
  bodyFatPercentage: 20.5,
  disposition: 4,
  energy: 3,
  jointPain: { kneeLeft: 2, neck: 1 },
  musclePercentage: 40.5,
  notes: "Slept badly",
  offProtocol: true,
  restingMetabolismKcal: 1700,
  sick: true,
  sleepHours: 7.5,
  waistCm: 84.5,
  weightKg: 80.5,
}

/** The record the queued delete was made on. */
export const DELETED = {
  date: "2026-06-09",
  id: "record-to-delete",
  updatedAt: "2026-06-09T12:00:00.000Z",
}

const profile = {
  patch: {
    heightCm: 172,
    language: "es",
    lengthUnit: "in",
    measurementFields: ["waistCm", "notes"],
    reminderTime: "08:00",
    waterEnabled: true,
    waterStopTime: "22:00",
    waterTargetMl: 2500,
    weightUnit: "lb",
  },
  userId: "ana",
}

const drink = {
  amountMl: 300,
  attempted: false,
  date: "2026-06-12",
  id: "7f0c2f0e-7a55-4d0b-9a43-0f2f3c1b6a10",
  loggedAt: "2026-06-12T11:00:00.000Z",
  op: "put",
  queuedAt: "2026-06-12T11:00:00.000Z",
  status: "pending",
  userId: "ana",
}

/**
 * What each release whose format differs stored, oldest first. A phone left offline still holds it, so an entry is never edited: a build that stores something new adds one.
 */
export const STORED_QUEUES: Record<string, StoredQueues> = {
  "v0.10.0": {
    default: { "weekilo-pending-profile": profile },
    "weekilo-outbox": {
      [DELETED.date]: {
        baseUpdatedAt: DELETED.updatedAt,
        date: DELETED.date,
        id: DELETED.id,
        op: "delete",
        status: "pending",
        userId: "ana",
      },
      "2026-06-11": {
        baseUpdatedAt: null,
        date: "2026-06-11",
        input,
        op: "put",
        status: "pending",
        userId: "ana",
      },
    },
    "weekilo-water-queue": { [drink.id]: drink },
  },
  // Adds the changes a request may have carried with no answer.
  "v0.11.0": {
    default: { "weekilo-pending-profile": profile },
    "weekilo-outbox": {
      [DELETED.date]: {
        baseUpdatedAt: DELETED.updatedAt,
        date: DELETED.date,
        id: DELETED.id,
        op: "delete",
        status: "pending",
        unanswered: [null],
        userId: "ana",
      },
      "2026-06-11": {
        baseUpdatedAt: null,
        date: "2026-06-11",
        input,
        op: "put",
        status: "pending",
        unanswered: [input],
        userId: "ana",
      },
    },
    "weekilo-water-queue": { [drink.id]: drink },
  },
  // Adds the container a drink was logged from.
  "v0.13.0": {
    default: { "weekilo-pending-profile": profile },
    "weekilo-outbox": {
      [DELETED.date]: {
        baseUpdatedAt: DELETED.updatedAt,
        date: DELETED.date,
        id: DELETED.id,
        op: "delete",
        status: "pending",
        unanswered: [null],
        userId: "ana",
      },
      "2026-06-11": {
        baseUpdatedAt: null,
        date: "2026-06-11",
        input,
        op: "put",
        status: "pending",
        unanswered: [input],
        userId: "ana",
      },
    },
    "weekilo-water-queue": {
      [drink.id]: { ...drink, containerName: "Bottle" },
    },
  },
}
