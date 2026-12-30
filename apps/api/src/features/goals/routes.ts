import { Hono } from "hono"

import type {
  GoalListResponse,
  GoalResponse,
  GoalSaveResponse,
} from "@contracts/goals"
import type { OkResponse } from "@contracts/http"
import { createGoalStartDateError } from "../../http/request-validation"
import { userToday } from "../../http/user-settings"
import type { AppEnv } from "../../types"
import { isDateOnly } from "@domain/date"
import { deletePastGoal } from "./delete-past-goal"
import { endGoal } from "./end-goal"
import { listGoals } from "./list-goals"
import { loadMinStart, loadStartReference, saveGoal } from "./save-goal"

/** The active goal: `GET`, `PUT` and `DELETE /api/goal`. */
export const goalRoutes = new Hono<AppEnv>()

/** The goal history: `GET /api/goals` and `DELETE /api/goals/:id`. */
export const goalHistoryRoutes = new Hono<AppEnv>()

goalRoutes.get("/", async (c) => {
  const repositories = c.get("repositories")
  const today = userToday(c.get("user").timeZone)
  const startDate = c.req.query("startDate") ?? today

  if (!isDateOnly(startDate) || startDate > today) {
    throw createGoalStartDateError()
  }

  const goal = await repositories.goals.getActive()
  const [startReference, minStart] = await Promise.all([
    loadStartReference(repositories, startDate, goal),
    loadMinStart(repositories),
  ])

  return c.json({ goal, startReference, minStart } satisfies GoalResponse)
})

goalRoutes.put("/", async (c) => {
  const body: unknown = await c.req.json().catch(() => null)
  const goal = await saveGoal(
    c.get("repositories"),
    body,
    userToday(c.get("user").timeZone),
  )

  return c.json({ goal } satisfies GoalSaveResponse)
})

goalRoutes.delete("/", async (c) => {
  await endGoal(c.get("repositories").goals, userToday(c.get("user").timeZone))

  return c.json({ ok: true } satisfies OkResponse)
})

goalHistoryRoutes.get("/", async (c) => {
  const body = await listGoals(c.get("repositories").goals, {
    from: c.req.query("from") ?? null,
    to: c.req.query("to") ?? null,
  })

  return c.json(body satisfies GoalListResponse)
})

goalHistoryRoutes.delete("/:id", async (c) => {
  await deletePastGoal(c.get("repositories").goals, c.req.param("id"))

  return c.json({ ok: true } satisfies OkResponse)
})
