import { createHash, randomBytes } from "node:crypto"

import { app } from "../../apps/api/src/app"
import { ConsentDetails } from "../../contracts/oauth"
import { readBody } from "./contracts"
import type { createTestEnv } from "./test-env"

export const OAUTH_ORIGIN = "https://weekilo.test"
export const RESOURCE = `${OAUTH_ORIGIN}/mcp`
export const CLIENT_REDIRECT = "https://client.example/callback"

type TestEnv = ReturnType<typeof createTestEnv>

export type Tokens = {
  access_token: string
  expires_in: number
  refresh_token: string
}

/** Drives the flow an MCP client and its user's browser go through, over the real OAuth provider. */
export function createOAuthClient(testEnv: TestEnv) {
  const send = (path: string, init: RequestInit = {}) =>
    app.request(`${OAUTH_ORIGIN}${path}`, init, testEnv.env)

  async function register(metadata: Record<string, unknown> = {}) {
    const response = await send("/oauth/register", {
      body: JSON.stringify({
        client_name: "Test client",
        redirect_uris: [CLIENT_REDIRECT],
        token_endpoint_auth_method: "none",
        ...metadata,
      }),
      headers: { "content-type": "application/json" },
      method: "POST",
    })
    const body = (await response.json()) as { client_id: string }

    return body.client_id
  }

  /** The query a client opens the consent page with, and the verifier it keeps. */
  function authorizationRequest(
    clientId: string,
    params: Record<string, string> = {},
  ) {
    const verifier = randomBytes(32).toString("base64url")
    const query = new URLSearchParams({
      client_id: clientId,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      redirect_uri: CLIENT_REDIRECT,
      resource: RESOURCE,
      response_type: "code",
      state: "client-state",
      ...params,
    })

    return { query: query.toString(), verifier }
  }

  const getConsent = (cookie: string, query: string) =>
    send(`/api/oauth/consent?${query}`, { headers: { cookie } })

  /** Opens a consent and returns it with the cookies the browser would send back. */
  async function openConsent(cookie: string, query: string) {
    const response = await getConsent(cookie, query)
    const body = await readBody(response, "GET /api/oauth/consent", 200)
    const bindings = response.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])

    return {
      details: ConsentDetails.parse(body),
      cookie: [cookie, ...bindings].join("; "),
    }
  }

  const decide = (
    cookie: string,
    body: { accountId: string; decision: "allow" | "deny"; handle: string },
    headers: Record<string, string> = {},
  ) =>
    send("/api/oauth/consent", {
      body: JSON.stringify(body),
      headers: {
        cookie,
        "content-type": "application/json",
        origin: OAUTH_ORIGIN,
        ...headers,
      },
      method: "POST",
    })

  const token = (params: Record<string, string>) =>
    send("/oauth/token", {
      body: new URLSearchParams(params).toString(),
      headers: { "content-type": "application/x-www-form-urlencoded" },
      method: "POST",
    })

  /** Consents as `accountId` and exchanges the code for tokens. */
  async function connect(
    accountId: string,
    cookie: string,
    clientId: string,
    params: Record<string, string> = {},
  ) {
    const { query, verifier } = authorizationRequest(clientId, params)
    const consent = await openConsent(cookie, query)
    const decided = await readBody(
      await decide(consent.cookie, {
        accountId,
        decision: "allow",
        handle: consent.details.handle,
      }),
      "POST /api/oauth/consent",
      200,
    )
    const code = new URL(decided.redirectTo).searchParams.get("code")!
    const response = await token({
      client_id: clientId,
      code,
      code_verifier: verifier,
      grant_type: "authorization_code",
      redirect_uri: params.redirect_uri ?? CLIENT_REDIRECT,
    })

    return (await response.json()) as Tokens
  }

  const refresh = (clientId: string, refreshToken: string) =>
    token({
      client_id: clientId,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    })

  const mcp = (
    accessToken: string | null,
    method = "tools/call",
    params: unknown = { arguments: {}, name: "list_measurements" },
  ) =>
    send("/mcp", {
      body: JSON.stringify({ id: 1, jsonrpc: "2.0", method, params }),
      headers: {
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
        ...(accessToken && { authorization: `Bearer ${accessToken}` }),
      },
      method: "POST",
    })

  /** The dates `list_measurements` answers this token with. */
  async function listDates(accessToken: string) {
    const text = await (await mcp(accessToken)).text()
    const data = text.startsWith("{")
      ? text
      : text
          .split("\n")
          .find((line) => line.startsWith("data:"))!
          .slice(5)
    const body = JSON.parse(data) as {
      result: { structuredContent: { items: { date: string }[] } }
    }

    return body.result.structuredContent.items.map((item) => item.date)
  }

  return {
    authorizationRequest,
    connect,
    decide,
    getConsent,
    listDates,
    mcp,
    openConsent,
    refresh,
    register,
    send,
    token,
  }
}
