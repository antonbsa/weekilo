import { describe, expect, it } from "vitest"

import { getSignInUrl } from "../../apps/web/src/routes/login/lib/sign-in-url"

describe("getSignInUrl", () => {
  it("carries the device language to the provider's sign-in start", () => {
    expect(getSignInUrl("github", "en", { pathname: "/", search: "" })).toBe(
      "/api/auth/github?language=en",
    )
    expect(
      getSignInUrl("google", "pt-BR", {
        pathname: "/history",
        search: "?from=1",
      }),
    ).toBe("/api/auth/google?language=pt-BR")
  })

  it("asks to return to the consent page with its request", () => {
    const url = getSignInUrl("github", "en", {
      pathname: "/authorize",
      search: "?client_id=a&state=b",
    })

    expect(new URL(url, "https://app.test").searchParams.get("return")).toBe(
      "/authorize?client_id=a&state=b",
    )
  })

  it("leaves an earlier failure's error out of the return path", () => {
    const url = getSignInUrl("github", "en", {
      pathname: "/authorize",
      search: "?client_id=a&error=access_denied",
    })

    expect(new URL(url, "https://app.test").searchParams.get("return")).toBe(
      "/authorize?client_id=a",
    )
  })
})
