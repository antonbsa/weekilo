import { type Context, Hono } from "hono"

import {
  ConsentDecisionRequest,
  type ConsentDecisionResponse,
  type ConsentResponse,
} from "@contracts/oauth"
import { createValidationError, parseBody } from "../../http/request-validation"
import type { AppEnv } from "../../types"
import { decideConsent, openConsent } from "./consent"

function setCookies(c: Context<AppEnv>, cookies: string[]) {
  c.header("cache-control", "no-store")

  for (const cookie of cookies) {
    c.header("set-cookie", cookie, { append: true })
  }
}

export const consentRoutes = new Hono<AppEnv>()

consentRoutes.get("/consent", async (c) => {
  const { body, cookies } = await openConsent(c.env, c.req.url)

  setCookies(c, cookies)

  return c.json(body satisfies ConsentResponse)
})

consentRoutes.post("/consent", async (c) => {
  const { accountId, decision, handle } = await parseBody(
    c,
    ConsentDecisionRequest,
    "VALIDATION_FAILED",
  )

  // The page names the account it showed, so a sign-in as someone else in another tab grants nothing.
  if (accountId !== c.get("userId")) {
    throw createValidationError("OAUTH_CONSENT_EXPIRED")
  }

  const { body, cookies } = await decideConsent(
    c.env,
    c.req.raw,
    { handle, isAllowed: decision === "allow" },
    accountId,
  )

  setCookies(c, cookies)

  return c.json(body satisfies ConsentDecisionResponse)
})
