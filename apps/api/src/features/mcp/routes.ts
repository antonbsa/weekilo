import { OAuthResourceServer } from "@cloudflare/workers-oauth-provider"
import { createMcpHandler } from "@modelcontextprotocol/server"
import { type Context, Hono } from "hono"

import { describeError } from "../../db/describe-error"
import {
  findPersonalTokenOwner,
  loadTokenOwner,
  type TokenOwner,
} from "../../http/require-api-token"
import type { AppBindings, AppEnv } from "../../types"
import {
  createAuthorizationServer,
  getOAuthAddresses,
  RESOURCE_METADATA_PATH,
  RESOURCE_PATH,
} from "../oauth/authorization-server"
import { createMcpServer } from "./server"

/** A connected app's token is `userId:grantId:secret`; a personal token never has a colon. */
const MAX_APP_TOKEN_LENGTH = 200

/** Who a connected app's token or a personal token reads for; null for any other string. */
async function findTokenOwner(
  env: AppBindings,
  requestUrl: string,
  resource: string,
  token: string,
): Promise<TokenOwner | null> {
  // KV refuses an oversized key, which would answer a bad token with an error instead of the 401.
  if (!token.includes(":") || token.length > MAX_APP_TOKEN_LENGTH) {
    return findPersonalTokenOwner(env.DB, token)
  }

  const grant = await createAuthorizationServer(requestUrl).validateToken(
    resource,
    token,
    env,
  )

  // The account may be gone while KV still holds its connection.
  return grant
    ? loadTokenOwner(env.DB, (grant.props as { userId: string }).userId)
    : null
}

/** `/mcp` and its metadata, which answer every missing or bad credential with the same 401. */
function serveResource(c: Context<AppEnv>) {
  const { origin, resource } = getOAuthAddresses(c.req.url)
  const resourceServer = new OAuthResourceServer<AppBindings, TokenOwner>({
    resourceMetadata: {
      authorization_servers: [origin],
      resource,
      resource_name: "Weekilo",
    },
    validateToken: (env) => async (audience, token) => {
      try {
        const owner = await findTokenOwner(env, c.req.url, audience, token)

        return owner ? { audience, props: owner } : null
      } catch (error) {
        // The library turns a throw into a bare 503 and drops the error.
        console.error("Token validation failed", describeError(error))
        throw error
      }
    },
    handler: {
      fetch(request, _env, ctx) {
        const { repositories, user } = ctx.props
        const handler = createMcpHandler(() =>
          createMcpServer(repositories, user),
        )

        return handler.fetch(request)
      },
    },
  })

  // The library only writes the token's props onto the context, and a test request has none.
  return resourceServer.fetch(c.req.raw, c.env, {} as ExecutionContext)
}

export const mcpRoutes = new Hono<AppEnv>()

mcpRoutes.all(RESOURCE_METADATA_PATH, serveResource)
// Every method goes through the token check first; the SDK then answers non-POST requests itself.
mcpRoutes.all(RESOURCE_PATH, serveResource)
