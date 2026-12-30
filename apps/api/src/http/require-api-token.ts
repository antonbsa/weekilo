import { createMiddleware } from "hono/factory"

import { UnauthorizedError } from "@errors"
import { recordApiTokenUse } from "../db/repositories/api-tokens"
import type { User } from "../db/repositories/users"
import type { AppEnv } from "../types"
import { hashSecret } from "./credentials"
import {
  createRequestRepositories,
  type RequestRepositories,
} from "./request-repositories"

const BEARER_PATTERN = /^bearer +(.+)$/i

function invalidToken() {
  return new UnauthorizedError({
    action: "Send the header Authorization: Bearer <token>.",
    code: "API_TOKEN_INVALID",
    message: "Missing or invalid API token.",
  })
}

export type TokenOwner = { repositories: RequestRepositories; user: User }

/** The account and its repositories; null when the account no longer exists. */
export async function loadTokenOwner(
  db: D1Database,
  userId: string,
): Promise<TokenOwner | null> {
  const repositories = createRequestRepositories(db, userId)
  const user = await repositories.users.getById(userId)

  return user && { repositories, user }
}

/** Who a personal token reads for, stamping its use; null for an unknown or revoked one. */
export async function findPersonalTokenOwner(
  db: D1Database,
  token: string,
): Promise<TokenOwner | null> {
  const userId = await recordApiTokenUse(
    db,
    await hashSecret(token),
    new Date(),
  )

  return userId ? loadTokenOwner(db, userId) : null
}

/** Authorizes a route by a personal API token in `Authorization: Bearer`; the session cookie never does (ADR 0047). */
export const requireApiToken = createMiddleware<AppEnv>(async (c, next) => {
  const token = BEARER_PATTERN.exec(c.req.header("authorization") ?? "")?.[1]
  const owner = token ? await findPersonalTokenOwner(c.env.DB, token) : null

  if (!owner) {
    throw invalidToken()
  }

  const { repositories, user } = owner

  c.set("user", user)
  c.set("userId", user.id)
  c.set("repositories", repositories)
  await next()
})
