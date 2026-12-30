import type { AppBindings } from "../../types"
import { createAuthorizationServer } from "./authorization-server"

/** Ends every connected app of the account; KV is not covered by the D1 cascade. */
export async function revokeConnections(
  env: AppBindings,
  requestUrl: string,
  userId: string,
) {
  const oauth = createAuthorizationServer(requestUrl).getOAuthApi(env)
  let cursor: string | undefined

  do {
    const page = await oauth.listUserGrants(userId, { cursor })

    for (const grant of page.items) {
      await oauth.revokeGrant(grant.id, userId)
    }

    cursor = page.cursor
  } while (cursor)
}
