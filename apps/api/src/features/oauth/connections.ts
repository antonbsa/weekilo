import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider"

import type { ConnectedAppListResponse } from "@contracts/connected-apps"
import { createNotFoundError } from "../../http/request-validation"
import type { AppBindings } from "../../types"
import { createAuthorizationServer } from "./authorization-server"

/** What a connection keeps about its app, so listing never fetches the app's metadata document. */
export type ConnectionMetadata = { clientName: string | null }

async function listGrants(oauth: OAuthHelpers, userId: string) {
  const grants = []
  let cursor: string | undefined

  do {
    const page = await oauth.listUserGrants(userId, { cursor })

    grants.push(...page.items)
    cursor = page.cursor
  } while (cursor)

  return grants
}

/** The account's connected apps, one item per connection, oldest first. */
export async function listConnections(
  env: AppBindings,
  requestUrl: string,
  userId: string,
): Promise<ConnectedAppListResponse> {
  const oauth = createAuthorizationServer(requestUrl).getOAuthApi(env)
  const grants = await listGrants(oauth, userId)

  return {
    items: grants
      .sort((a, b) => a.createdAt - b.createdAt)
      .map(({ createdAt, id, metadata }) => ({
        connectedAt: new Date(createdAt * 1000).toISOString(),
        id,
        // A connection made before the name was kept has none.
        name: (metadata as Partial<ConnectionMetadata>).clientName ?? null,
      })),
  }
}

/** Ends one connection of the account; another account's is not found. */
export async function revokeConnection(
  env: AppBindings,
  requestUrl: string,
  userId: string,
  id: string,
) {
  const oauth = createAuthorizationServer(requestUrl).getOAuthApi(env)
  const grants = await listGrants(oauth, userId)

  // The library revokes an unknown id without a word.
  if (!grants.some((grant) => grant.id === id)) {
    throw createNotFoundError("CONNECTED_APP_NOT_FOUND")
  }

  await oauth.revokeGrant(id, userId)
}

/** Ends every connected app of the account; KV is not covered by the D1 cascade. */
export async function revokeConnections(
  env: AppBindings,
  requestUrl: string,
  userId: string,
) {
  const oauth = createAuthorizationServer(requestUrl).getOAuthApi(env)

  for (const grant of await listGrants(oauth, userId)) {
    await oauth.revokeGrant(grant.id, userId)
  }
}
