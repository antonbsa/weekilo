import * as z from "zod"
import { expect } from "vitest"

import type { ErrorStatusCode, SerializedAppError } from "../../contracts/http"
import {
  contractOf,
  type RESPONSE_CONTRACTS,
  type ResponseRoute,
} from "../response-contracts"

type Registry = typeof RESPONSE_CONTRACTS

type BodyOf<
  R extends ResponseRoute,
  S extends number,
> = S extends ErrorStatusCode
  ? SerializedAppError
  : Registry[R] extends infer Entry
    ? S extends keyof Entry
      ? Entry[S] extends z.ZodType
        ? z.output<Entry[S]>
        : never
      : never
    : never

/** The statuses `route` can be read with: its success statuses and every error status. */
type StatusOf<R extends ResponseRoute> =
  | Extract<keyof Registry[R], number>
  | ErrorStatusCode

/** Asserts the status and JSON content type of `response`, parses its whole body with the contract of `route` at `status`, and returns it typed. */
export async function readBody<R extends ResponseRoute, S extends StatusOf<R>>(
  response: Response,
  route: R,
  status: S,
): Promise<BodyOf<R, S>> {
  const label = `${route} -> ${status}`

  expect(response.status, `${label}: status`).toBe(status)
  expect(
    response.headers.get("content-type"),
    `${label}: content type`,
  ).toMatch(/^application\/json/)

  const schema = contractOf(route, status)

  if (!schema) {
    throw new Error(`${label}: the registry has no contract for this status`)
  }

  const result = schema.safeParse(await response.json())

  expect(
    result.success,
    `${label}: body breaks its contract\n${result.error ? z.prettifyError(result.error) : ""}`,
  ).toBe(true)

  if (status >= 400) {
    expect(
      (result.data as SerializedAppError).statusCode,
      `${label}: statusCode of the error body`,
    ).toBe(status)
  }

  return result.data as BodyOf<R, S>
}
