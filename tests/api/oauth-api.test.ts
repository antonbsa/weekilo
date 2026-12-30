import { afterEach, describe, expect, it, vi } from "vitest"

import { app } from "../../apps/api/src/app"
import { readBody } from "./contracts"
import {
  CLIENT_REDIRECT,
  createOAuthClient,
  OAUTH_ORIGIN,
  RESOURCE,
} from "./oauth-client"
import { createTestEnv } from "./test-env"

const DAY_MS = 24 * 60 * 60 * 1000

/** The metadata documents these clients publish, as fetched on 2026-12-29. */
const CLIENT_DOCUMENTS = {
  "Claude.ai": {
    document: {
      client_id: "https://claude.ai/oauth/mcp-oauth-client-metadata",
      client_name: "Claude",
      client_uri: "https://claude.ai",
      grant_types: [
        "authorization_code",
        "refresh_token",
        "urn:ietf:params:oauth:grant-type:jwt-bearer",
      ],
      redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    redirectUri: "https://claude.ai/api/mcp/auth_callback",
    shown: {
      isLoopback: false,
      redirectHost: "claude.ai",
      verifiedDomain: "claude.ai",
    },
  },
  "Claude Code": {
    document: {
      application_type: "native",
      client_id: "https://claude.ai/oauth/claude-code-client-metadata",
      client_name: "Claude Code",
      client_uri: "https://claude.ai",
      grant_types: ["authorization_code", "refresh_token"],
      redirect_uris: ["http://localhost/callback", "http://127.0.0.1/callback"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    // It listens on a port it picks for each sign-in.
    redirectUri: "http://localhost:3118/callback",
    shown: {
      isLoopback: true,
      redirectHost: "localhost",
      verifiedDomain: "claude.ai",
    },
  },
  ChatGPT: {
    document: {
      client_id: "https://chatgpt.com/oauth/client.json",
      client_name: "ChatGPT",
      client_uri: "https://chatgpt.com/",
      grant_types: [
        "authorization_code",
        "refresh_token",
        "urn:ietf:params:oauth:grant-type:jwt-bearer",
      ],
      jwks_uri: "https://chatgpt.com/oauth/jwks.json",
      redirect_uris: ["https://chatgpt.com/connector_platform_oauth_redirect"],
      response_types: ["code"],
      token_endpoint_auth_method: "private_key_jwt",
      token_endpoint_auth_methods_supported: ["none", "private_key_jwt"],
      token_endpoint_auth_signing_alg: "RS256",
    },
    redirectUri: "https://chatgpt.com/connector_platform_oauth_redirect",
    shown: {
      isLoopback: false,
      redirectHost: "chatgpt.com",
      verifiedDomain: "chatgpt.com",
    },
  },
}

/** Ana and Bia each own one measurement and a session. */
function setup() {
  const testEnv = createTestEnv()

  testEnv.insertMeasurement(testEnv.createUser("ana"), {
    date: "2026-06-10",
    weight_kg: 72,
  })
  testEnv.insertMeasurement(testEnv.createUser("bia"), {
    date: "2026-06-11",
    weight_kg: 60,
  })

  return {
    ...testEnv,
    ...createOAuthClient(testEnv),
    ana: testEnv.createSession("ana"),
    bia: testEnv.createSession("bia"),
  }
}

function serveClientDocument(document: { client_id: string }) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url === document.client_id
        ? Response.json(document)
        : new Response(null, { status: 404 }),
    ),
  )
}

const grantKeys = async (kv: KVNamespace) =>
  (await kv.list({ prefix: "grant:" })).keys

/** What a caller of `/mcp` can tell two refusals apart by. */
const fingerprint = async (response: Response) => ({
  body: await response.text(),
  headers: [...response.headers],
  status: response.status,
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("discovery", () => {
  it("leads from an unauthenticated call to the authorization server", async () => {
    const { mcp, send } = setup()
    const refused = await mcp(null)

    expect(refused.status).toBe(401)
    expect(refused.headers.get("www-authenticate")).toBe(
      `Bearer realm="OAuth", resource_metadata="${OAUTH_ORIGIN}/.well-known/oauth-protected-resource/mcp"`,
    )

    const resource = await send("/.well-known/oauth-protected-resource/mcp")

    expect(await resource.json()).toMatchObject({
      authorization_servers: [OAUTH_ORIGIN],
      resource: RESOURCE,
    })

    const server = await send("/.well-known/oauth-authorization-server")

    expect(await server.json()).toMatchObject({
      authorization_endpoint: `${OAUTH_ORIGIN}/authorize`,
      code_challenge_methods_supported: ["S256"],
      issuer: OAUTH_ORIGIN,
      registration_endpoint: `${OAUTH_ORIGIN}/oauth/register`,
      token_endpoint: `${OAUTH_ORIGIN}/oauth/token`,
    })
  })

  it("refuses a registration too large to be a client", async () => {
    const { env, send } = setup()
    const response = await send("/oauth/register", {
      body: JSON.stringify({
        client_name: "a".repeat(20_000),
        redirect_uris: [CLIENT_REDIRECT],
      }),
      headers: { "content-type": "application/json" },
      method: "POST",
    })

    expect(response.status).toBe(413)
    expect((await env.OAUTH_KV.list({})).keys).toEqual([])
  })
})

describe("connecting an app", () => {
  it.each(Object.entries(CLIENT_DOCUMENTS))(
    "connects %s from its metadata document and lists the measurements",
    async (_, { document, redirectUri, shown }) => {
      const { ana, connect, listDates, openConsent, authorizationRequest } =
        setup()

      serveClientDocument(document)

      const { query } = authorizationRequest(document.client_id, {
        redirect_uri: redirectUri,
      })
      const { details } = await openConsent(ana, query)

      expect(details).toMatchObject({
        clientName: document.client_name,
        ...shown,
      })

      const tokens = await connect("ana", ana, document.client_id, {
        redirect_uri: redirectUri,
      })

      expect(await listDates(tokens.access_token)).toEqual(["2026-06-10"])
    },
  )

  it("connects a client that registers itself, with its name unverified", async () => {
    const { ana, authorizationRequest, connect, listDates, ...client } = setup()
    const clientId = await client.register({
      client_name: "Evil\u202e <b>app</b>",
    })
    const { query } = authorizationRequest(clientId)
    const { details } = await client.openConsent(ana, query)

    expect(details).toMatchObject({
      clientName: "Evil <b>app</b>",
      isLoopback: false,
      redirectHost: "client.example",
      verifiedDomain: null,
    })

    const tokens = await connect("ana", ana, clientId)

    expect(tokens.expires_in).toBe(3600)
    expect(await listDates(tokens.access_token)).toEqual(["2026-06-10"])
  })

  it.each([
    "http://localhost:4000/callback",
    "http://127.0.0.1:4000/callback",
    "http://127.8.9.10/callback",
    "http://[::1]:4000/callback",
  ])("warns that %s is the user's own computer", async (redirectUri) => {
    const { ana, authorizationRequest, openConsent, register } = setup()
    const clientId = await register({ redirect_uris: [redirectUri] })
    const { query } = authorizationRequest(clientId, {
      redirect_uri: redirectUri,
    })

    expect((await openConsent(ana, query)).details.isLoopback).toBe(true)
  })

  it.each([
    ["no name", {}, null],
    ["an endless name", { client_name: "a".repeat(200) }, "a".repeat(80)],
  ])("shows a client with %s safely", async (_, metadata, clientName) => {
    const { ana, authorizationRequest, openConsent, register } = setup()
    const clientId = await register({ client_name: undefined, ...metadata })
    const { query } = authorizationRequest(clientId)

    expect((await openConsent(ana, query)).details.clientName).toBe(clientName)
  })

  it("gives each account its own data through the same client", async () => {
    const { ana, bia, connect, listDates, register } = setup()
    const clientId = await register()
    const anaTokens = await connect("ana", ana, clientId)
    const biaTokens = await connect("bia", bia, clientId)

    expect(await listDates(anaTokens.access_token)).toEqual(["2026-06-10"])
    expect(await listDates(biaTokens.access_token)).toEqual(["2026-06-11"])
  })
})

describe("consent", () => {
  async function opened() {
    const setUp = setup()
    const clientId = await setUp.register()
    const { query } = setUp.authorizationRequest(clientId)
    const consent = await setUp.openConsent(setUp.ana, query)
    const decision = {
      accountId: "ana",
      decision: "allow" as const,
      handle: consent.details.handle,
    }

    return { ...setUp, clientId, consent, decision, query }
  }

  const errorCode = async (
    response: Response,
    route: "GET /api/oauth/consent" | "POST /api/oauth/consent",
  ) => (await readBody(response, route, 400)).code

  it("needs a session", async () => {
    const { consent, decide, decision, getConsent, query } = await opened()

    expect((await getConsent("", query)).status).toBe(401)
    expect(
      (
        await decide(
          consent.cookie.replace(/weekilo_session=[^;]+; /, ""),
          decision,
        )
      ).status,
    ).toBe(401)
  })

  it("returns a refusal to the client with its state and gives no access", async () => {
    const { consent, decide, decision, env } = await opened()
    const { redirectTo } = await readBody(
      await decide(consent.cookie, { ...decision, decision: "deny" }),
      "POST /api/oauth/consent",
      200,
    )
    const target = new URL(redirectTo)

    expect(`${target.origin}${target.pathname}`).toBe(CLIENT_REDIRECT)
    expect(Object.fromEntries(target.searchParams)).toEqual({
      error: "access_denied",
      iss: OAUTH_ORIGIN,
      state: "client-state",
    })
    expect(await grantKeys(env.OAUTH_KV)).toEqual([])
  })

  it("is answered once, by the browser that opened it, for the account it showed", async () => {
    const { ana, bia, consent, decide, decision, env } = await opened()
    const otherBrowser = await decide(ana, decision)
    const otherAccount = await decide(
      consent.cookie.replace(ana, bia),
      decision,
    )

    expect(await errorCode(otherBrowser, "POST /api/oauth/consent")).toBe(
      "OAUTH_CONSENT_EXPIRED",
    )
    expect(await errorCode(otherAccount, "POST /api/oauth/consent")).toBe(
      "OAUTH_CONSENT_EXPIRED",
    )
    expect(await grantKeys(env.OAUTH_KV)).toEqual([])

    expect((await decide(consent.cookie, decision)).status).toBe(200)
    expect(
      await errorCode(
        await decide(consent.cookie, decision),
        "POST /api/oauth/consent",
      ),
    ).toBe("OAUTH_CONSENT_EXPIRED")
    expect(await grantKeys(env.OAUTH_KV)).toHaveLength(1)
  })

  it("refuses a form post from another site", async () => {
    const { consent, decision, env, send } = await opened()
    const response = await send("/api/oauth/consent", {
      body: JSON.stringify(decision),
      headers: {
        cookie: consent.cookie,
        "content-type": "text/plain",
        origin: "https://evil.example",
      },
      method: "POST",
    })

    expect(response.status).toBe(403)
    expect(await grantKeys(env.OAUTH_KV)).toEqual([])
  })

  it.each([
    ["an unknown client", { client_id: "unknown" }],
    ["an unregistered redirect", { redirect_uri: "https://evil.example/cb" }],
  ])("never redirects for %s", async (_, params) => {
    const { ana, authorizationRequest, clientId, getConsent } = await opened()
    const { query } = authorizationRequest(clientId, params)
    const response = await getConsent(ana, query)

    expect(response.status).toBe(400)
    expect(await errorCode(response, "GET /api/oauth/consent")).toBe(
      "OAUTH_REQUEST_INVALID",
    )
  })

  it("sends a request without PKCE back to the validated redirect", async () => {
    const { ana, clientId, getConsent } = await opened()
    const query = new URLSearchParams({
      client_id: clientId,
      redirect_uri: CLIENT_REDIRECT,
      response_type: "code",
      state: "client-state",
    })
    const body = await readBody(
      await getConsent(ana, query.toString()),
      "GET /api/oauth/consent",
      200,
    )
    const redirectTo = "redirectTo" in body ? body.redirectTo : null

    expect(redirectTo).toContain(`${CLIENT_REDIRECT}?error=invalid_request`)
    expect(redirectTo).toContain("state=client-state")
  })
})

describe("credentials", () => {
  it("answers every unknown, expired and revoked credential with the same 401", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })

    const { ana, connect, mcp, register, send, token } = setup()
    const clientId = await register()
    const expired = await connect("ana", ana, clientId)

    vi.setSystemTime(Date.now() + 2 * 60 * 60 * 1000)

    const revoked = await connect("ana", ana, await register())
    const { token: personal, item } = await readBody(
      await send("/api/tokens", {
        body: JSON.stringify({ name: "Script" }),
        headers: {
          cookie: ana,
          "content-type": "application/json",
          origin: OAUTH_ORIGIN,
        },
        method: "POST",
      }),
      "POST /api/tokens",
      201,
    )

    expect((await mcp(revoked.access_token)).status).toBe(200)
    expect((await mcp(personal)).status).toBe(200)

    await send(`/api/tokens/${item.id}`, {
      headers: { cookie: ana, origin: OAUTH_ORIGIN },
      method: "DELETE",
    })

    const revokedClient = await register()
    const revocable = await connect("ana", ana, revokedClient)

    // Revoking the refresh token ends the whole connection, access token included.
    await token({ client_id: revokedClient, token: revocable.refresh_token })

    const refusals = await Promise.all(
      [
        "unknown",
        "ana:unknowngrant0000:secret",
        `a:b:${"c".repeat(600)}`,
        personal,
        expired.access_token,
        revocable.access_token,
        revocable.refresh_token,
      ].map(async (credential) => fingerprint(await mcp(credential))),
    )

    expect(refusals[0]).toMatchObject({ body: "", status: 401 })
    expect(refusals[0].headers).toContainEqual([
      "www-authenticate",
      `Bearer realm="OAuth", resource_metadata="${OAUTH_ORIGIN}/.well-known/oauth-protected-resource/mcp", error="invalid_token"`,
    ])
    expect(new Set(refusals.map((r) => JSON.stringify(r))).size).toBe(1)
  })

  it("keeps a connected app's token off the collector and every session route", async () => {
    const { ana, connect, register, send } = setup()
    const tokens = await connect("ana", ana, await register())
    const routes = app.routes.filter(
      (route) =>
        route.method !== "ALL" &&
        /^\/api\/(?!auth\/github|auth\/google|auth\/logout|auth\/dev|health)/.test(
          route.path,
        ),
    )

    expect(routes.map((route) => route.path)).toContain(
      "/api/collector/measurements",
    )

    for (const route of routes) {
      for (const credential of [tokens.access_token, tokens.refresh_token]) {
        const response = await send(route.path.replace(/:\w+/g, "1"), {
          headers: { authorization: `Bearer ${credential}` },
          method: route.method,
        })

        expect(response.status, `${route.method} ${route.path}`).toBe(401)
      }
    }
  })

  it("keeps a connection while it is used and ends it after 30 idle days", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })

    const { ana, connect, listDates, refresh, register } = setup()
    const clientId = await register()
    let tokens = await connect("ana", ana, clientId)

    // Three times 29 days is past any lifetime counted from the consent.
    for (let use = 0; use < 3; use++) {
      vi.setSystemTime(Date.now() + 29 * DAY_MS)

      const response = await refresh(clientId, tokens.refresh_token)

      expect(response.status).toBe(200)
      tokens = await response.json()
      expect(await listDates(tokens.access_token)).toEqual(["2026-06-10"])
    }

    vi.setSystemTime(Date.now() + 30 * DAY_MS)

    const idle = await refresh(clientId, tokens.refresh_token)

    expect(idle.status).toBe(400)
    expect(await idle.json()).toMatchObject({ error: "invalid_grant" })
  })

  it("never logs a code, a token or a session id", async () => {
    const spies = (["log", "warn", "error"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => {}),
    )
    const { ana, connect, mcp, refresh, register, token } = setup()
    const clientId = await register()
    const tokens = await connect("ana", ana, clientId)

    await refresh(clientId, "ana:wrong:refresh-secret")
    await token({
      client_id: clientId,
      code: "ana:wrong:code-secret",
      grant_type: "authorization_code",
    })
    await mcp("ana:wrong:access-secret")

    const logged = JSON.stringify(spies.flatMap((spy) => spy.mock.calls))

    expect(logged).toContain("OAuth request refused")

    for (const secret of [
      "refresh-secret",
      "code-secret",
      "access-secret",
      tokens.access_token,
      tokens.refresh_token,
      ana.split("=")[1],
    ]) {
      expect(logged).not.toContain(secret)
    }
  })
})

describe("connected apps", () => {
  const listApps = async (
    send: ReturnType<typeof setup>["send"],
    cookie: string,
  ) =>
    (
      await readBody(
        await send("/api/connected-apps", { headers: { cookie } }),
        "GET /api/connected-apps",
        200,
      )
    ).items
  const revokeApp = (
    send: ReturnType<typeof setup>["send"],
    cookie: string,
    id: string,
  ) =>
    send(`/api/connected-apps/${id}`, {
      headers: { cookie, origin: OAUTH_ORIGIN },
      method: "DELETE",
    })

  it("lists each connection with its app's name and date, the same app twice", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-12-01T10:00:00.000Z"))

    const { ana, connect, register, refresh, send } = setup()
    const { document, redirectUri } = CLIENT_DOCUMENTS["Claude.ai"]
    const connectClaude = () =>
      connect("ana", ana, document.client_id, { redirect_uri: redirectUri })

    expect(await listApps(send, ana)).toEqual([])

    serveClientDocument(document)

    const first = await connectClaude()

    vi.setSystemTime(new Date("2026-12-05T10:00:00.000Z"))
    await connectClaude()
    vi.setSystemTime(new Date("2026-12-09T10:00:00.000Z"))
    await connect("ana", ana, await register({ client_name: undefined }))
    // Using a connection doesn't move the date it was made.
    await refresh(document.client_id, first.refresh_token)

    const apps = await listApps(send, ana)

    expect(apps).toEqual([
      {
        connectedAt: "2026-12-01T10:00:00.000Z",
        id: expect.any(String),
        name: "Claude",
      },
      {
        connectedAt: "2026-12-05T10:00:00.000Z",
        id: expect.any(String),
        name: "Claude",
      },
      {
        connectedAt: "2026-12-09T10:00:00.000Z",
        id: expect.any(String),
        name: null,
      },
    ])
    expect(new Set(apps.map(({ id }) => id)).size).toBe(3)
  })

  it("ends only the revoked connection", async () => {
    const { ana, connect, listDates, mcp, refresh, register, send } = setup()
    const createToken = (name: string) =>
      send("/api/tokens", {
        body: JSON.stringify({ name }),
        headers: {
          cookie: ana,
          "content-type": "application/json",
          origin: OAUTH_ORIGIN,
        },
        method: "POST",
      })
    const revokedClient = await register({ client_name: "Revoked" })
    const revoked = await connect("ana", ana, revokedClient)
    const kept = await connect(
      "ana",
      ana,
      await register({ client_name: "Kept" }),
    )
    const { token: personal } = await readBody(
      await createToken("Script"),
      "POST /api/tokens",
      201,
    )
    const app = (await listApps(send, ana)).find(
      ({ name }) => name === "Revoked",
    )!

    expect(
      await readBody(
        await revokeApp(send, ana, app.id),
        "DELETE /api/connected-apps/:id",
        200,
      ),
    ).toEqual({ ok: true })

    expect((await listApps(send, ana)).map(({ name }) => name)).toEqual([
      "Kept",
    ])
    expect((await mcp(revoked.access_token)).status).toBe(401)
    expect((await refresh(revokedClient, revoked.refresh_token)).status).toBe(
      400,
    )
    expect(await listDates(kept.access_token)).toEqual(["2026-06-10"])
    expect(await listDates(personal)).toEqual(["2026-06-10"])
  })

  it("leaves the token limit to the tokens", async () => {
    const { ana, connect, register, send } = setup()

    await connect("ana", ana, await register())

    for (const name of ["one", "two", "three"]) {
      const created = await send("/api/tokens", {
        body: JSON.stringify({ name }),
        headers: {
          cookie: ana,
          "content-type": "application/json",
          origin: OAUTH_ORIGIN,
        },
        method: "POST",
      })

      expect(created.status).toBe(201)
    }

    await connect("ana", ana, await register())

    expect(await listApps(send, ana)).toHaveLength(2)
  })

  it("never shows or revokes another account's connection", async () => {
    const { ana, bia, connect, listDates, register, send } = setup()
    const tokens = await connect("ana", ana, await register())
    const [app] = await listApps(send, ana)

    expect(await listApps(send, bia)).toEqual([])

    for (const id of [app.id, `ana:${app.id}`, "unknown"]) {
      const refused = await readBody(
        await revokeApp(send, bia, encodeURIComponent(id)),
        "DELETE /api/connected-apps/:id",
        404,
      )

      expect(refused.code).toBe("CONNECTED_APP_NOT_FOUND")
    }

    expect(await listDates(tokens.access_token)).toEqual(["2026-06-10"])
  })
})

describe("deleting the account", () => {
  async function connected() {
    const setUp = setup()
    const clientId = await setUp.register()
    const tokens = await setUp.connect("ana", setUp.ana, clientId)
    const biaTokens = await setUp.connect("bia", setUp.bia, clientId)
    const deleteAna = () =>
      setUp.send("/api/me", {
        headers: { cookie: setUp.ana, origin: OAUTH_ORIGIN },
        method: "DELETE",
      })

    return { ...setUp, biaTokens, clientId, deleteAna, tokens }
  }

  it("revokes its connections and leaves other accounts connected", async () => {
    const account = await connected()

    expect((await account.deleteAna()).status).toBe(200)

    const keys = await account.env.OAUTH_KV.list({})

    expect(keys.keys.filter(({ name }) => name.includes(":ana:"))).toEqual([])
    expect(
      await fingerprint(await account.mcp(account.tokens.access_token)),
    ).toEqual(await fingerprint(await account.mcp("unknown")))
    expect(
      (await account.refresh(account.clientId, account.tokens.refresh_token))
        .status,
    ).toBe(400)
    expect(await account.listDates(account.biaTokens.access_token)).toEqual([
      "2026-06-11",
    ])
  })

  it("still deletes it when KV fails, and refuses the connection left behind", async () => {
    const account = await connected()

    vi.spyOn(console, "error").mockImplementation(() => {})

    const list = vi
      .spyOn(account.env.OAUTH_KV, "list")
      .mockRejectedValue(new Error("KV is down"))

    expect((await account.deleteAna()).status).toBe(200)
    list.mockRestore()

    expect(await grantKeys(account.env.OAUTH_KV)).toHaveLength(2)
    expect((await account.mcp(account.tokens.access_token)).status).toBe(401)

    const refreshed = await account.refresh(
      account.clientId,
      account.tokens.refresh_token,
    )

    expect(await refreshed.json()).toMatchObject({ error: "invalid_grant" })
    // The refused exchange revokes what the deletion missed.
    expect(await grantKeys(account.env.OAUTH_KV)).toHaveLength(1)
  })
})
