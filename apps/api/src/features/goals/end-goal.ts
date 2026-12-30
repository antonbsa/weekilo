import { addDays } from "@domain/date"
import type { GoalEndResponse } from "@contracts/goals"
import type { RequestRepositories } from "../../http/request-repositories"
import { createNotFoundError } from "../../http/request-validation"

/** Ends the active goal yesterday, so a new one can start on `today`, and answers with the goal as it was. */
export async function endGoal(
  repository: RequestRepositories["goals"],
  today: string,
): Promise<GoalEndResponse> {
  const active = await repository.getActive()

  if (!active) {
    throw createNotFoundError("GOAL_NOT_FOUND")
  }

  // A goal that started today would end before it started, so it is removed instead
  if (active.startDate >= today) {
    await repository.delete(active.id)

    return { previousGoal: active, endDate: null }
  }

  const endDate = addDays(today, -1)

  await repository.end(active.id, endDate)

  return { previousGoal: active, endDate }
}
