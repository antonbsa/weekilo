import {
  OAuthAuthorizationServer,
  OAuthError,
} from "@cloudflare/workers-oauth-provider"

import { AUTHORIZE_PATH } from "@domain/consent"
import { createRequestRepositories } from "../../http/request-repositories"
import type { AppBindings } from "../../types"

const DAY_SECONDS = 24 * 60 * 60
/** A connection ends this long after its last token refresh (ADR 0085). */
const CONNECTION_IDLE_SECONDS = 30 * DAY_SECONDS

export const TOKEN_PATH = "/oauth/token"
export const REGISTRATION_PATH = "/oauth/register"
export const AUTHORIZATION_SERVER_METADATA_PATH =
  "/.well-known/oauth-authorization-server"
export const RESOURCE_PATH = "/mcp"
export const RESOURCE_METADATA_PATH = `/.well-known/oauth-protected-resource${RESOURCE_PATH}`

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"])

/** The issuer and resource follow the address the request arrived on, so no environment has to declare its own URL. */
export function getOAuthAddresses(requestUrl: string) {
  const url = new URL(requestUrl)
  // The library refuses to be built for a plain-http remote host, so one never becomes an issuer.
  const origin = LOOPBACK_HOSTNAMES.has(url.hostname)
    ? url.origin
    : `https://${url.host}`

  return { origin, resource: `${origin}${RESOURCE_PATH}` }
}

export function createAuthorizationServer(requestUrl: string) {
  const { origin, resource } = getOAuthAddresses(requestUrl)

  return new OAuthAuthorizationServer<AppBindings>({
    authorizeEndpoint: `${origin}${AUTHORIZE_PATH}`,
    clientIdMetadataDocumentEnabled: true,
    clientRegistrationEndpoint: `${origin}${REGISTRATION_PATH}`,
    issuer: origin,
    // Without the idle TTL a connection ends 30 days after consent, however often it is used.
    refreshTokenIdleTTL: CONNECTION_IDLE_SECONDS,
    refreshTokenTTL: CONNECTION_IDLE_SECONDS,
    resources: [resource],
    tokenEndpoint: `${origin}${TOKEN_PATH}`,
    // Only the failed check: a description or detail can repeat what the client sent.
    onError: ({ code, internal, status }) => {
      console.warn("OAuth request refused", {
        category: internal?.category,
        code,
        reason: internal?.reason,
        status,
      })
    },
    // A connection of a deleted account is revoked at its next exchange, in case the deletion missed it.
    tokenExchangeCallback: async ({ env, userId }) => {
      const { users } = createRequestRepositories(env.DB, userId)

      if (!(await users.getById(userId))) {
        throw new OAuthError("invalid_grant", {
          description: "The account no longer exists",
        })
      }
    },
  })
}
