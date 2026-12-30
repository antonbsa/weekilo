import type { RequestRepositories } from "../../http/request-repositories"
import {
  createNotFoundError,
  createValidationError,
} from "../../http/request-validation"

/** Deletes one goal of the history; the active one has to be ended first. */
export async function deletePastGoal(
  repository: RequestRepositories["goals"],
  id: string,
): Promise<void> {
  if (await repository.deletePast(id)) {
    return
  }

  const active = await repository.getActive()

  throw active?.id === id
    ? createValidationError("PAST_GOAL_STILL_ACTIVE")
    : createNotFoundError("PAST_GOAL_NOT_FOUND")
}
