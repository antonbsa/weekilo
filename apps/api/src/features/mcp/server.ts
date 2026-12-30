import { McpServer } from "@modelcontextprotocol/server"
import * as z from "zod"

import { buildImportAgentPrompt } from "@domain/import-agent-prompt"
import { GoalListResponse } from "@contracts/goals"
import { CollectorMeasurementsResponse } from "@contracts/measurements"
import { CollectorWaterResponse } from "@contracts/water"
import type { User } from "../../db/repositories/users"
import type { RequestRepositories } from "../../http/request-repositories"
import { listCollectorMeasurements } from "../collector/list-measurements"
import { listCollectorWaterTotals } from "../collector/list-water-totals"
import { listGoals } from "../goals/list-goals"
import { renderImportFormat } from "../import-format/render-import-format"
import { answerTool } from "./answer-tool"
import { registerGoalTools } from "./goal-tools"

const IMPORT_FORMAT_URI = "weekilo://import-format"

const dateRangeInput = z.object({
  from: z
    .string()
    .optional()
    .describe("Start date, inclusive, in YYYY-MM-DD format."),
  to: z
    .string()
    .optional()
    .describe("End date, inclusive, in YYYY-MM-DD format."),
})

/** Builds the server for one request; the tools only ever reach what `repositories` (scoped to `user`) hold, and the ones that write exist only with `canWrite`. */
export function createMcpServer(
  repositories: RequestRepositories,
  user: User,
  { canWrite }: { canWrite: boolean },
): McpServer {
  const server = new McpServer({
    name: "weekilo",
    title: "Weekilo",
    description: canWrite
      ? "Reads the body measurements, weight goals and water intake recorded in Weekilo, and sets the weight goal."
      : "Read-only access to the body measurements, weight goals and water intake recorded in Weekilo.",
    version: "1.0.0",
  })

  server.registerTool(
    "list_measurements",
    {
      title: "List measurements",
      description:
        "Lists the user's body measurements in ascending date order, with the derived values (BMI, fat and muscle in kg). Without filters, returns all of them.",
      inputSchema: dateRangeInput,
      outputSchema: CollectorMeasurementsResponse,
      annotations: { readOnlyHint: true },
    },
    ({ from, to }) =>
      answerTool(() =>
        listCollectorMeasurements(repositories.measurements, user.heightCm, {
          from: from ?? null,
          to: to ?? null,
        }),
      ),
  )

  server.registerTool(
    "list_goals",
    {
      title: "List goals",
      description:
        "Lists the user's weight goals in force over the period, in ascending start order, with each goal's targets, pace, starting references and validity period. Without filters, returns all of them.",
      inputSchema: dateRangeInput,
      outputSchema: GoalListResponse,
      annotations: { readOnlyHint: true },
    },
    ({ from, to }) =>
      answerTool(() =>
        listGoals(repositories.goals, {
          from: from ?? null,
          to: to ?? null,
        }),
      ),
  )

  server.registerTool(
    "list_water_totals",
    {
      title: "List water totals",
      description:
        "Lists the user's water intake per day in ml, in ascending date order. A date with nothing logged is absent, which is not the same as zero. Without filters, returns every date.",
      inputSchema: dateRangeInput,
      outputSchema: CollectorWaterResponse,
      annotations: { readOnlyHint: true },
    },
    ({ from, to }) =>
      answerTool(() =>
        listCollectorWaterTotals(repositories.waterLogs, {
          from: from ?? null,
          to: to ?? null,
        }),
      ),
  )

  if (canWrite) {
    registerGoalTools(server, repositories, user)
  }

  server.registerResource(
    "import-format",
    IMPORT_FORMAT_URI,
    {
      title: "Import format",
      description:
        "Instructions for the CSV format Weekilo imports, for converting a spreadsheet.",
      mimeType: "text/markdown",
    },
    () => ({
      contents: [
        {
          uri: IMPORT_FORMAT_URI,
          mimeType: "text/markdown",
          text: renderImportFormat(),
        },
      ],
    }),
  )

  server.registerPrompt(
    "convert_spreadsheet",
    {
      title: "Convert spreadsheet",
      description:
        "Converts the user's spreadsheet into a CSV in the Weekilo import format.",
    },
    () => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: buildImportAgentPrompt("in the import format included below"),
          },
        },
        {
          role: "user",
          content: {
            type: "resource",
            resource: {
              uri: IMPORT_FORMAT_URI,
              mimeType: "text/markdown",
              text: renderImportFormat(),
            },
          },
        },
      ],
    }),
  )

  return server
}
