import type { SessionUser } from "../../contracts/auth"
import type {
  Goal,
  GoalMetricValues,
  GoalSaveInput,
  GoalStartBound,
} from "../../contracts/goals"
import type { ListedMeasurement } from "../../contracts/measurements"
import type { TrendPoint } from "../../contracts/trends"
import { addDays } from "../../domain/date"
import {
  emptyWeek,
  listedMeasurement,
  type Page,
  type Route,
  signedInEnglishSession,
  trendPoint,
} from "./fixtures"

export const ACTIVE_GOAL: Goal = {
  deadline: null,
  endDate: null,
  id: "g1",
  startBodyFatPercentage: null,
  startDate: "2026-06-01",
  startMusclePercentage: null,
  startWaistCm: null,
  startWeightKg: 80,
  targetBodyFatPercentage: null,
  targetMusclePercentage: null,
  targetWaistCm: null,
  targetWeightKg: 72,
  toleranceKg: null,
  type: "lose",
  weeklyRateKg: null,
}

// Fixed with page.clock, so the deadline is a day of the next month
export const NOW = new Date(2026, 5, 12, 12)
const PAST_START = { bodyFatPercentage: 25, weightKg: 83 }

export function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({
    body: JSON.stringify(body),
    contentType: "application/json",
    status,
  })
}

/** A stateful mock of what Home, Settings and the goal screens load, recording each PUT body; without `points` and `records`, there is only a weight of 80 kg today. */
export async function mockGoalApi(
  page: Page,
  options: {
    history?: Goal[]
    initial?: Goal | null
    minStart?: GoalStartBound | null
    putError?: { code: string; params?: Record<string, number | string> }
    points?: TrendPoint[]
    records?: ListedMeasurement[]
    startWeightKg?: number
    user?: Partial<SessionUser>
  } = {},
) {
  let goal = options.initial ?? null
  let history = options.history ?? []
  /** Ends the active goal the day before `nextStart`; one that started on it leaves no entry. */
  const endActive = (nextStart: string) => {
    if (goal && goal.startDate < nextStart) {
      history = [...history, { ...goal, endDate: addDays(nextStart, -1) }]
    }

    goal = null
  }
  const startReference: GoalMetricValues = {
    bodyFatPercentage: 22,
    musclePercentage: null,
    waistCm: 90,
    weightKg: options.startWeightKg ?? 80,
  }
  const puts: GoalSaveInput[] = []
  const referenceQueries: Array<string | null> = []
  let deletes = 0
  const deletedIds: string[] = []
  let heldReads: { matches: RegExp; released: Promise<void> } | null = null

  await page.clock.setFixedTime(NOW)

  await page.route("**/api/auth/session", (route) =>
    json(route, { user: { ...signedInEnglishSession.user, ...options.user } }),
  )
  await page.route("**/api/dashboard/weekly", (route) =>
    json(route, {
      current: emptyWeek,
      previous: { ...emptyWeek, isCurrentWeek: false },
    }),
  )
  await page.route("**/api/tokens", (route) => json(route, { items: [] }))
  await page.route("**/api/goals", (route) =>
    json(route, { items: goal ? [...history, goal] : history }),
  )
  await page.route("**/api/goals/*", (route) => {
    const id = route.request().url().split("/").pop()!

    deletedIds.push(id)
    history = history.filter((item) => item.id !== id)

    return json(route, { ok: true })
  })
  await page.route("**/api/trends", (route) =>
    json(route, { points: options.points ?? [trendPoint("2026-06-12", 80)] }),
  )
  await page.route("**/api/measurements?*", (route) =>
    json(route, {
      items: options.records ?? [listedMeasurement("2026-06-12", 80)],
    }),
  )
  // A regex, since the glob "**/api/goal" doesn't match a `?startDate=` query
  await page.route(/\/api\/goal(\?.*)?$/, async (route) => {
    const method = route.request().method()

    if (method === "PUT") {
      puts.push(route.request().postDataJSON() as GoalSaveInput)

      if (options.putError) {
        return json(
          route,
          {
            action: "Review the goal details and try again.",
            code: options.putError.code,
            message: "The goal breaks a rule.",
            name: "ValidationError",
            params: options.putError.params,
            statusCode: 400,
          },
          400,
        )
      }

      // `intent` is of the request, not of the goal the API answers
      const input: Partial<GoalSaveInput> = { ...puts[puts.length - 1] }

      delete input.intent

      if (puts[puts.length - 1].intent === "new") {
        endActive(input.startDate ?? "2026-06-12")
      }

      goal = {
        deadline: null,
        id: `saved-${puts.length}`,
        startBodyFatPercentage: input.targetBodyFatPercentage ? 22 : null,
        startMusclePercentage: null,
        startWaistCm: input.targetWaistCm ? 90 : null,
        startWeightKg: 80,
        startDate: "2026-06-10",
        endDate: null,
        targetBodyFatPercentage: null,
        targetMusclePercentage: null,
        targetWaistCm: null,
        toleranceKg: null,
        weeklyRateKg: null,
        ...input,
      } as Goal

      return json(route, { goal })
    }

    if (method === "DELETE") {
      deletes += 1
      endActive("2026-06-12")

      return json(route, { ok: true })
    }

    // A past start has its own reference, so the preview can tell the dates apart
    const startDate = new URL(route.request().url()).searchParams.get(
      "startDate",
    )

    referenceQueries.push(startDate)

    if (heldReads?.matches.test(route.request().url())) {
      await heldReads.released
    }

    return json(route, {
      goal,
      minStart: options.minStart ?? null,
      startReference: startDate
        ? { ...startReference, ...PAST_START }
        : startReference,
    })
  })

  return {
    /** The past goals deleted, by id. */
    deletedIds,
    deletes: () => deletes,
    /** Holds the reads whose address matches until the returned function is called. */
    holdReads: (matches: RegExp) => {
      let release = () => {}

      heldReads = {
        matches,
        released: new Promise((resolve) => (release = resolve)),
      }

      return () => release()
    },
    puts,
    referenceQueries,
    /** Changes the stored goal as another device would. */
    setGoal: (next: Goal | null) => {
      goal = next
    },
  }
}
