import { DrizzleQueryError } from "drizzle-orm"

/**
 * The loggable part of an unexpected error: Drizzle puts the bound parameters (measurements, notes, emails, token hashes) in `message`, `stack` and `params`, so a failed query logs only its text and its cause as `name: message`.
 */
export function describeError(error: unknown): Record<string, string> {
  const name = error instanceof Error ? error.name : "UnknownError"

  // A failed batch throws D1's own error, which names tables and columns but no values.
  if (error instanceof Error && error.message.startsWith("D1_ERROR:")) {
    return { cause: error.message, name }
  }

  if (!(error instanceof DrizzleQueryError)) {
    return { name }
  }

  const description: Record<string, string> = { name, query: error.query }

  if (error.cause instanceof Error) {
    description.cause = `${error.cause.name}: ${error.cause.message}`
  }

  return description
}
