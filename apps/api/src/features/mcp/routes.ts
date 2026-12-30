import { OAuthResourceServer } from "@cloudflare/workers-oauth-provider"
import { createMcpHandler } from "@modelcontextprotocol/server"
import { type Context, Hono } from "hono"

import { recordApiTokenUse } from "../../db/repositories/api-tokens"
import { describeError } from "../../db/describe-error"
import type { User } from "../../db/repositories/users"
import { hashSecret } from "../../http/credentials"
import {
  createRequestRepositories,
  type RequestRepositories,
} from "../../http/request-repositories"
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

type TokenOwner = { repositories: RequestRepositories; user: User }

/** Who a connected app's token or a personal token reads for; null for any other string. */
async function findTokenOwner(
  env: AppBindings,
  requestUrl: string,
  resource: string,
  token: string,
): Promise<TokenOwner | null> {
  let userId: string | null | undefined

  // KV refuses an oversized key, which would answer a bad token with an error instead of the 401.
  if (token.includes(":") && token.length <= MAX_APP_TOKEN_LENGTH) {
    const grant = await createAuthorizationServer(requestUrl).validateToken(
      resource,
      token,
      env,
    )

    userId = (grant?.props as { userId: string } | undefined)?.userId
  } else {
    userId = await recordApiTokenUse(
      env.DB,
      await hashSecret(token),
      new Date(),
    )
  }

  // The account may be gone while KV still holds its connection.
  if (!userId) return null

  const repositories = createRequestRepositories(env.DB, userId)
  const user = await repositories.users.getById(userId)

  return user && { repositories, user }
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
