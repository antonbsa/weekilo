import { addDays } from "@domain/date"
import type { RequestRepositories } from "../../http/request-repositories"
import { createNotFoundError } from "../../http/request-validation"

/** Ends the active goal yesterday, so a new one can start on `today`. */
export async function endGoal(
  repository: RequestRepositories["goals"],
  today: string,
): Promise<void> {
  const active = await repository.getActive()

  if (!active) {
    throw createNotFoundError("GOAL_NOT_FOUND")
  }

  // A goal that started today would end before it started, so it is removed instead
  if (active.startDate >= today) {
    await repository.delete(active.id)
  } else {
    await repository.end(active.id, addDays(today, -1))
  }
}
