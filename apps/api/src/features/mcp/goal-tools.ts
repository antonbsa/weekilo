import type { McpServer } from "@modelcontextprotocol/server"
import * as z from "zod"

import {
  GoalChange,
  GoalChangeResponse,
  GoalEndResponse,
} from "@contracts/goals"
import type { User } from "../../db/repositories/users"
import type { RequestRepositories } from "../../http/request-repositories"
import { userToday } from "../../http/user-settings"
import { endGoal } from "../goals/end-goal"
import { changeGoal } from "../goals/save-goal"
import { answerTool } from "./answer-tool"

const INTENT_CHOICE =
  'Set intent to "adjust" to change the active goal or "new" to start another one. Ask the user if it isn\'t clear.'

const { shape } = GoalChange

const saveGoalInput = GoalChange.extend({
  intent: z
    .enum(shape.intent.options, { error: INTENT_CHOICE })
    .describe(INTENT_CHOICE),
  type: shape.type.describe("Required for a new goal."),
  targetWeightKg: shape.targetWeightKg.describe(
    "Target weight in kg. Required for a new goal.",
  ),
  toleranceKg: shape.toleranceKg.describe(
    "Only for maintain, where it is required: the accepted distance from the target, in kg.",
  ),
  deadline: shape.deadline.describe(
    "Date to reach the target, in YYYY-MM-DD format, after today. Not for maintain, nor together with weeklyRateKg.",
  ),
  weeklyRateKg: shape.weeklyRateKg.describe(
    "Pace in kg per week, always positive. Not for maintain, nor together with deadline.",
  ),
  targetBodyFatPercentage: shape.targetBodyFatPercentage.describe(
    "Optional body fat limit, in %: at most this.",
  ),
  targetMusclePercentage: shape.targetMusclePercentage.describe(
    "Optional muscle limit, in %: at least this.",
  ),
  targetWaistCm: shape.targetWaistCm.describe(
    "Optional waist limit, in cm: at most this.",
  ),
})

/** The tools that change the goal, for connected apps only (ADR 0086). */
export function registerGoalTools(
  server: McpServer,
  repositories: RequestRepositories,
  user: User,
) {
  server.registerTool(
    "save_goal",
    {
      title: "Save goal",
      description: [
        "Changes the user's weight goal, either adjusting the active goal or starting a new one. When it isn't clear which one the user wants, ask the user before calling; never guess.",
        'intent "adjust" changes the active goal in place and keeps its start, so its pace doesn\'t restart. Send only the values to change: a value left out stays, and null clears it. To swap the deadline for a weekly rate, or the other way around, send the old one as null.',
        'intent "new" starts another goal today from only the values sent. The active goal ends yesterday, stays in the history and can\'t be reopened; if it also started today, the new one replaces it.',
        "The answer has the goal as saved and previousGoal, the active goal as it was before.",
      ].join("\n"),
      inputSchema: saveGoalInput,
      outputSchema: GoalChangeResponse,
      annotations: {
        destructiveHint: true,
        openWorldHint: false,
        readOnlyHint: false,
      },
    },
    (change) =>
      answerTool(
        () => changeGoal(repositories, change, userToday(user.timeZone)),
        {
          GOAL_NOT_FOUND:
            'Ask the user whether to start one, then call save_goal with intent "new" and every value of the goal.',
        },
      ),
  )

  server.registerTool(
    "end_goal",
    {
      title: "End goal",
      description:
        "Ends the user's active weight goal without starting another. Its last day is yesterday, and it stays in the history and can't be reopened; a goal that started today is removed instead. The answer has previousGoal, the goal as it was, and endDate, null when it was removed. To replace the goal, call save_goal with intent \"new\" instead.",
      inputSchema: z.strictObject({}),
      outputSchema: GoalEndResponse,
      annotations: {
        destructiveHint: true,
        openWorldHint: false,
        readOnlyHint: false,
      },
    },
    () =>
      answerTool(() => endGoal(repositories.goals, userToday(user.timeZone)), {
        GOAL_NOT_FOUND: "There is nothing to end.",
      }),
  )
}
