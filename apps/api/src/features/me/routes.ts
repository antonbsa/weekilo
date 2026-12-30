import { Hono } from "hono"

import { UpdateProfileRequest, type SessionResponse } from "@contracts/auth"
import type { OkResponse } from "@contracts/http"
import { UnauthorizedError } from "@errors"
import { parseBody } from "../../http/request-validation"
import type { AppEnv } from "../../types"
import { clearSessionCookie } from "../auth/session"
import { revokeConnections } from "../oauth/revoke-connections"
import { updateProfile } from "./update-profile"

export const meRoutes = new Hono<AppEnv>()

meRoutes.patch("/", async (c) => {
  const update = await parseBody(
    c,
    UpdateProfileRequest,
    "INVALID_PROFILE_INPUT",
  )

  const user = await updateProfile(c.get("repositories"), c.get("user"), update)

  if (!user) {
    throw new UnauthorizedError()
  }

  return c.json({ user } satisfies SessionResponse)
})

meRoutes.delete("/", async (c) => {
  const userId = c.get("userId")

  await c.get("repositories").users.delete(userId)
  clearSessionCookie(c)

  // After the rows, so a KV failure can't keep an account alive: without them every token is already refused.
  try {
    await revokeConnections(c.env, c.req.url, userId)
  } catch (error) {
    console.error(
      "Revoking a deleted account's connections failed",
      error instanceof Error ? `${error.name}: ${error.message}` : "unknown",
    )
  }

  return c.json({ ok: true } satisfies OkResponse)
})
