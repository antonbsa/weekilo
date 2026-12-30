import type { ErrorCode } from "@contracts/http"
import { NotFoundError, ValidationError } from "@errors"

/** Answers a tool call with the body as JSON; a refusal becomes a tool error. `actions` replaces what an error tells the reader to do, where the app's advice doesn't fit an agent. */
export async function answerTool<T extends Record<string, unknown>>(
  load: () => Promise<T>,
  actions: Partial<Record<ErrorCode, string>> = {},
) {
  try {
    const body = await load()

    return {
      content: [{ type: "text" as const, text: JSON.stringify(body) }],
      structuredContent: body,
    }
  } catch (error) {
    // The caller's mistake, so the model gets to read it and retry instead of seeing a protocol error.
    if (error instanceof ValidationError || error instanceof NotFoundError) {
      return {
        content: [
          {
            type: "text" as const,
            text: `${error.message} ${actions[error.code] ?? error.action}`,
          },
        ],
        isError: true,
      }
    }

    throw error
  }
}
