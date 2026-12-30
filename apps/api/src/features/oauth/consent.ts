import {
  AuthorizationError,
  CimdFetchError,
} from "@cloudflare/workers-oauth-provider"

import type { ConsentDecisionResponse, ConsentResponse } from "@contracts/oauth"
import { AUTHORIZE_PATH } from "@domain/consent"
import { createValidationError } from "../../http/request-validation"
import type { AppBindings } from "../../types"
import {
  createAuthorizationServer,
  getOAuthAddresses,
} from "./authorization-server"
import { cleanClientName } from "./client-display"
import type { ConnectionMetadata } from "./connections"

type ConsentResult<Body> = {
  body: Body
  /** Set and clear the cookie that binds a consent to the browser that opened it. */
  cookies: string[]
}

/** Validates the authorization request in `search` and describes it for the consent page. */
export async function openConsent(
  env: AppBindings,
  requestUrl: string,
): Promise<ConsentResult<ConsentResponse>> {
  const oauth = createAuthorizationServer(requestUrl).getOAuthApi(env)
  const { origin } = getOAuthAddresses(requestUrl)
  const { search } = new URL(requestUrl)

  try {
    const request = await oauth.parseAuthRequest(
      new Request(`${origin}${AUTHORIZE_PATH}${search}`),
    )
    const details = await oauth.describeConsent(request)
    const { handle, headers } = await oauth.beginConsent(request)

    return {
      body: {
        clientName: cleanClientName(details.clientName, details.clientId),
        handle,
        isLoopback: details.redirectIsLoopback,
        redirectHost: details.redirectHost,
        // Only a metadata document proves a domain; a registered client names itself.
        verifiedDomain: details.clientDomain ?? null,
      },
      cookies: headers.getSetCookie(),
    }
  } catch (error) {
    // The library sets `redirectTo` only once the client and its redirect URI are validated.
    if (error instanceof AuthorizationError && error.redirectTo) {
      return { body: { redirectTo: error.redirectTo }, cookies: [] }
    }

    if (
      error instanceof AuthorizationError ||
      error instanceof CimdFetchError
    ) {
      throw createValidationError("OAUTH_REQUEST_INVALID")
    }

    throw error
  }
}

/** Grants or refuses the request stored when the consent was opened, never one the page sends back. */
export async function decideConsent(
  env: AppBindings,
  request: Request,
  { handle, isAllowed }: { handle: string; isAllowed: boolean },
  userId: string,
): Promise<ConsentResult<ConsentDecisionResponse>> {
  const oauth = createAuthorizationServer(request.url).getOAuthApi(env)

  try {
    if (!isAllowed) {
      const denied = await oauth.denyConsent(request, handle)

      return {
        body: { redirectTo: denied.redirectTo },
        cookies: denied.headers.getSetCookie(),
      }
    }

    const approved = await oauth.approveConsent(request, handle)
    const client = await oauth.describeConsent(approved.request)
    const { redirectTo } = await oauth.completeAuthorization({
      metadata: {
        clientName: cleanClientName(client.clientName, client.clientId),
      } satisfies ConnectionMetadata,
      props: { userId },
      request: approved.request,
      scope: approved.request.scope,
      userId,
    })

    return {
      body: { redirectTo },
      cookies: approved.headers.getSetCookie(),
    }
  } catch (error) {
    if (
      error instanceof AuthorizationError ||
      error instanceof CimdFetchError
    ) {
      throw createValidationError("OAUTH_CONSENT_EXPIRED")
    }

    throw error
  }
}
