import { type Context, Hono } from "hono"
import { bodyLimit } from "hono/body-limit"

import type { AppEnv } from "../../types"
import {
  AUTHORIZATION_SERVER_METADATA_PATH,
  createAuthorizationServer,
  REGISTRATION_PATH,
  TOKEN_PATH,
} from "./authorization-server"

/** Both endpoints are public, and the library alone would read up to 1 MiB and store it in KV. */
const MAX_BODY_BYTES = 16 * 1024

const limitBody = bodyLimit({
  maxSize: MAX_BODY_BYTES,
  // An OAuth error body, not the app's: the caller is a protocol client.
  onError: () =>
    Response.json(
      {
        error: "invalid_request",
        error_description: "Request body is too large",
      },
      { status: 413 },
    ),
})

function serveAuthorizationServer(c: Context<AppEnv>) {
  // The protocol endpoints never use the execution context, which a test request doesn't have.
  return createAuthorizationServer(c.req.url).fetch(
    c.req.raw,
    c.env,
    {} as ExecutionContext,
  )
}

/** Discovery, registration, token, refresh and revocation: public, and answered by the OAuth library. */
export const oauthRoutes = new Hono<AppEnv>()

oauthRoutes.all(AUTHORIZATION_SERVER_METADATA_PATH, serveAuthorizationServer)
oauthRoutes.all(TOKEN_PATH, limitBody, serveAuthorizationServer)
oauthRoutes.all(REGISTRATION_PATH, limitBody, serveAuthorizationServer)
