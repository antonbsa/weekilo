import { afterEach, describe, expect, it, vi } from "vitest"

import { app } from "../../apps/api/src/app"
import { parseReturnPath } from "../../apps/api/src/features/auth/return-path"
import { createTestEnv } from "./test-env"

const ORIGIN = "https://weekilo.test"
const CONSENT =
  "/authorize?client_id=abc&state=s%3D1&redirect_uri=https%3A%2F%2Fa"

describe("parseReturnPath", () => {
  it("keeps the consent page with its request", () => {
    expect(parseReturnPath(CONSENT, ORIGIN)).toBe(CONSENT)
  })

  it("keeps a long request that still fits the cookie", () => {
    const long = `/authorize?state=${"a".repeat(3000)}`

    expect(parseReturnPath(long, ORIGIN)).toBe(long)
  })

  it.each([
    undefined,
    "",
    "/",
    "/settings",
    "authorize",
    "https://evil.example/authorize",
    `${ORIGIN}/authorize`,
    "//evil.example/authorize",
    "/\\evil.example/authorize",
    "\\\\evil.example",
    "/authorize\\..\\..\\evil",
    "/\t/evil.example/authorize",
    "/\n/evil.example",
    "%2F%2Fevil.example",
    "/%2F%2Fevil.example",
    "/%5Cevil.example",
    "/authorize/../settings",
    "/authorize%2F..%2Fsettings",
    "/authorize/extra",
    "javascript:alert(1)",
    `/authorize?state=${"a".repeat(4000)}`,
    // Short enough as sent, but over a cookie's size once encoded.
    `/authorize?state=${"%3A".repeat(1000)}`,
  ])("refuses %j", (value) => {
    expect(parseReturnPath(value, ORIGIN)).toBeNull()
  })

  it("never returns an address outside the app", () => {
    for (const value of ["/authorize?next=//evil.example", "/./authorize"]) {
      const path = parseReturnPath(value, ORIGIN)!

      expect(new URL(path, ORIGIN).origin).toBe(ORIGIN)
      expect(new URL(path, ORIGIN).pathname).toBe("/authorize")
    }
  })
})

/** Answers the token and profile requests of either provider, so a callback succeeds. */
function stubProviders() {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString("base64url")
  const now = Math.floor(Date.now() / 1000)
  const idToken = `${encode({ alg: "RS256" })}.${encode({
    aud: "test-google-client-id",
    exp: now + 600,
    iat: now,
    iss: "https://accounts.google.com",
    sub: "g-1",
  })}.c2ln`

  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input)

      if (url.startsWith("https://api.github.com/user/emails")) {
        return Response.json([])
      }

      if (url === "https://api.github.com/user") {
        return Response.json({ id: 1, login: "octocat", name: null })
      }

      return Response.json({
        access_token: "provider-token",
        id_token: url.includes("google") ? idToken : undefined,
        token_type: "bearer",
      })
    }),
  )
}

afterEach(() => vi.unstubAllGlobals())

describe.each(["github", "google"])(
  "returning after %s sign-in",
  (provider) => {
    async function start(returnPath?: string) {
      const { env } = createTestEnv()
      const query = returnPath
        ? `?${new URLSearchParams({ return: returnPath })}`
        : ""
      const response = await app.request(
        `${ORIGIN}/api/auth/${provider}${query}`,
        {},
        env,
      )
      const state = new URL(response.headers.get("location")!).searchParams.get(
        "state",
      )!
      const cookies = response.headers
        .getSetCookie()
        .map((value) => value.split(";")[0])
        .filter((value) => !value.endsWith("="))
      const callback = (params: string, extraCookie = "") =>
        app.request(
          `${ORIGIN}/api/auth/${provider}/callback?${params}`,
          { headers: { cookie: [...cookies, extraCookie].join("; ") } },
          env,
        )

      return { callback, state }
    }

    it("goes back to the consent it was asked from", async () => {
      stubProviders()

      const { callback, state } = await start(CONSENT)
      const page = await (await callback(`code=c&state=${state}`)).text()

      expect(page).toContain(
        `content="0;url=${CONSENT.replaceAll("&", "&amp;")}"`,
      )
    })

    it("keeps the consent when the sign-in is cancelled", async () => {
      const { callback, state } = await start(CONSENT)
      const response = await callback(`error=access_denied&state=${state}`)

      expect(response.headers.get("location")).toBe(`${CONSENT}&error=declined`)
    })

    it("forgets an abandoned attempt's consent when a new sign-in asks for none", async () => {
      const { env } = createTestEnv()
      const name = `weekilo_${provider}_oauth_return`
      const response = await app.request(
        `${ORIGIN}/api/auth/${provider}`,
        { headers: { cookie: `${name}=${encodeURIComponent(CONSENT)}` } },
        env,
      )
      const cleared = response.headers
        .getSetCookie()
        .find((cookie) => cookie.startsWith(`${name}=`))

      expect(cleared).toMatch(/=; Max-Age=0/)
      // A browser only clears the cookie when the path matches the one it was set with.
      expect(cleared).toContain(`Path=/api/auth/${provider}`)
    })

    it("goes Home for a return outside the app, even from a planted cookie", async () => {
      stubProviders()

      const { callback, state } = await start("//evil.example/authorize")
      const response = await callback(
        `code=c&state=${state}`,
        `weekilo_${provider}_oauth_return=${encodeURIComponent("https://evil.example/")}`,
      )

      expect(await response.text()).toContain('content="0;url=/"')
    })
  },
)
