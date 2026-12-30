import type { ConsentDetails } from "../../contracts/oauth"
import { UnauthorizedError, ValidationError } from "../../infra/errors"

import { expect, type Page, signedInEnglishSession, test } from "./fixtures"

const details: ConsentDetails = {
  clientName: "Claude",
  handle: "handle-1",
  isLoopback: false,
  redirectHost: "claude.ai",
  verifiedDomain: "claude.ai",
}

const invalidRequest = new ValidationError({
  action: "Start connecting again from the app.",
  code: "OAUTH_REQUEST_INVALID",
  message: "This connection request isn't valid.",
})

const authorizePath =
  "/authorize?response_type=code&client_id=abc&redirect_uri=https%3A%2F%2Fclaude.ai%2Fback&state=s1"

async function mockSession(page: Page) {
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ json: signedInEnglishSession }),
  )
}

/** Answers the page's two calls and the client's callback, and returns the decisions it posted. */
async function mockConsent(page: Page, shown: ConsentDetails = details) {
  const decisions: unknown[] = []

  await mockSession(page)
  await page.route("**/api/oauth/consent**", (route) => {
    if (route.request().method() === "GET") {
      return route.fulfill({ json: shown })
    }

    const decision = route.request().postDataJSON() as { decision: string }
    decisions.push(decision)

    return route.fulfill({
      json: {
        redirectTo:
          decision.decision === "allow"
            ? "https://claude.ai/back?code=c1&state=s1"
            : "https://claude.ai/back?error=access_denied&state=s1",
      },
    })
  })
  await page.route("https://claude.ai/**", (route) =>
    route.fulfill({ body: "Back in the client", contentType: "text/plain" }),
  )

  return decisions
}

test("shows who is asking and where the access goes, then allows it", async ({
  page,
}) => {
  const decisions = await mockConsent(page)
  const opened = page.waitForRequest("**/api/oauth/consent?**")

  await page.goto(authorizePath)

  expect(new URL((await opened).url()).search).toBe(
    new URL(authorizePath, "http://app.invalid").search,
  )
  await expect(page.getByText("Claude", { exact: true })).toBeVisible()
  await expect(page.getByText("Verified domain: claude.ai")).toBeVisible()
  await expect(page.getByText("Access goes to: claude.ai")).toBeVisible()
  await expect(
    page.getByText("It will be able to read and change your data in Weekilo."),
  ).toBeVisible()
  await expect(
    page.getByText("For now, the only thing it can change is your goal."),
  ).toBeVisible()
  await expect(page.getByText("Signed in as ana@example.com.")).toBeVisible()
  await expect(page.getByText("an app on this computer")).toBeHidden()

  await page.getByRole("button", { exact: true, name: "Allow" }).click()

  await expect(page.getByText("Back in the client")).toBeVisible()
  expect(page.url()).toBe("https://claude.ai/back?code=c1&state=s1")
  expect(decisions).toEqual([
    { accountId: "user-1", decision: "allow", handle: "handle-1" },
  ])
})

test("returns the user to the client when they refuse", async ({ page }) => {
  const decisions = await mockConsent(page)

  await page.goto(authorizePath)
  await page.getByRole("button", { name: "Don't allow" }).click()

  await expect(page.getByText("Back in the client")).toBeVisible()
  expect(page.url()).toContain("error=access_denied&state=s1")
  expect(decisions).toEqual([
    { accountId: "user-1", decision: "deny", handle: "handle-1" },
  ])
})

test("warns about an app on this computer whose name is unverified", async ({
  page,
}) => {
  await mockConsent(page, {
    ...details,
    clientName: null,
    isLoopback: true,
    redirectHost: "127.0.0.1:5123",
    verifiedDomain: null,
  })

  await page.goto(authorizePath)

  await expect(page.getByText("App without a name")).toBeVisible()
  await expect(page.getByText("Name unverified")).toBeVisible()
  await expect(page.getByText("Access goes to: 127.0.0.1:5123")).toBeVisible()
  await expect(page.getByText("an app on this computer")).toBeVisible()
})

test("says a request the server refuses is invalid, with nothing to allow", async ({
  page,
}) => {
  await mockSession(page)
  await page.route("**/api/oauth/consent**", (route) =>
    route.fulfill({ json: invalidRequest.toJSON(), status: 400 }),
  )

  await page.goto("/authorize?client_id=unknown")

  await expect(page.getByRole("alert")).toBeVisible()
  await expect(page.getByRole("button")).toHaveCount(0)
  await expect(page.getByRole("link", { name: "Open Weekilo" })).toBeVisible()
})

test("asks a signed-out user to sign in and come back to the same request", async ({
  page,
}) => {
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ json: new UnauthorizedError().toJSON(), status: 401 }),
  )

  await page.goto(authorizePath)

  for (const provider of ["github", "google"]) {
    const href = await page
      .locator(`a[href^="/api/auth/${provider}?"]`)
      .getAttribute("href")

    expect(
      new URL(href ?? "", "http://app.invalid").searchParams.get("return"),
    ).toBe(authorizePath)
  }
})
