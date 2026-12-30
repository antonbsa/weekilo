import type { ConnectedApp } from "../../contracts/connected-apps"
import { NotFoundError } from "../../infra/errors"

import { expect, type Page, signedInEnglishSession, test } from "./fixtures"

const PATH = "/settings/ai-agents"

// Midday UTC is the same day in every zone the tests run in.
const claude: ConnectedApp = {
  connectedAt: "2026-12-01T12:00:00.000Z",
  id: "c1",
  name: "Claude",
}
const claudeAgain: ConnectedApp = {
  ...claude,
  connectedAt: "2026-12-05T12:00:00.000Z",
  id: "c2",
}
const unnamed: ConnectedApp = {
  connectedAt: "2026-12-09T12:00:00.000Z",
  id: "c3",
  name: null,
}

/** A `/api/connected-apps` mock whose list shrinks as connections are revoked, and the ids it was asked to revoke. */
async function mockApps(page: Page, initial: ConnectedApp[]) {
  const apps = [...initial]
  const revoked: string[] = []

  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ json: signedInEnglishSession }),
  )
  await page.route("**/api/tokens", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            createdAt: "2026-11-02T12:00:00.000Z",
            id: "t1",
            lastFour: "x9Qk",
            lastUsedAt: null,
            name: "Script",
          },
        ],
      },
    }),
  )
  await page.route("**/api/connected-apps", (route) =>
    route.fulfill({ json: { items: apps } }),
  )
  await page.route("**/api/connected-apps/*", (route) => {
    const id = route.request().url().split("/").pop()!

    revoked.push(id)
    apps.splice(
      apps.findIndex((app) => app.id === id),
      1,
    )

    return route.fulfill({ json: { ok: true } })
  })

  return { apps, revoked }
}

const appRows = (page: Page) =>
  page.getByRole("region", { name: "Connected apps" }).getByRole("listitem")
const tokenRows = (page: Page) =>
  page.getByRole("region", { name: "API tokens" }).getByRole("listitem")

test("lists every connection with its app and date, apart from the tokens", async ({
  page,
}) => {
  await mockApps(page, [claude, claudeAgain, unnamed])
  await page.goto(PATH)

  await expect(appRows(page)).toHaveText([
    /^ClaudeConnected on 12\/01\/2026/,
    /^ClaudeConnected on 12\/05\/2026/,
    /^App without a nameConnected on 12\/09\/2026/,
  ])
  await expect(tokenRows(page)).toHaveText([/^Script/])
  await expect(page.getByRole("button", { name: "Create token" })).toBeEnabled()
})

test("revokes only the confirmed connection", async ({ page }) => {
  const { revoked } = await mockApps(page, [claude, claudeAgain])

  await page.goto(PATH)

  const revoke = page.getByRole("button", {
    name: "Revoke Claude, connected on 12/05/2026",
  })
  const confirmation = page.getByRole("alertdialog", {
    name: "Revoke access",
  })

  await revoke.click()
  await expect(confirmation).toContainText(
    '"Claude", connected on 12/05/2026, loses access within a minute.',
  )
  await confirmation.getByRole("button", { name: "Cancel" }).click()
  await expect(confirmation).toBeHidden()
  await expect(appRows(page)).toHaveCount(2)
  expect(revoked).toEqual([])

  await revoke.click()
  await confirmation.getByRole("button", { name: "Revoke" }).click()

  await expect(
    page.locator('[data-slot="toast-region"]').getByRole("status"),
  ).toContainText("Access revoked")
  await expect(appRows(page)).toHaveText([/12\/01\/2026/])
  await expect(tokenRows(page)).toHaveCount(1)
  expect(revoked).toEqual(["c2"])
})

test("a revoked connection stays off the list while the API still lists it", async ({
  page,
}) => {
  await mockApps(page, [claude, unnamed])

  let reads = 0

  // KV can still list a connection for a minute after it ends.
  await page.route("**/api/connected-apps", (route) => {
    reads += 1

    return route.fulfill({ json: { items: [claude, unnamed] } })
  })
  await page.goto(PATH)
  await expect(appRows(page)).toHaveCount(2)

  const readsBefore = reads

  await page.getByRole("button", { name: /^Revoke Claude/ }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Revoke" })
    .click()

  await expect(
    page.locator('[data-slot="toast-region"]').getByRole("status"),
  ).toContainText("Access revoked")
  await expect(appRows(page)).toHaveText([/^App without a name/])
  expect(reads).toBe(readsBefore)
})

test("a connection that already ended leaves the list when its revoke fails", async ({
  page,
}) => {
  const { apps } = await mockApps(page, [claude, unnamed])

  await page.route("**/api/connected-apps/*", (route) => {
    apps.shift()

    return route.fulfill({
      json: new NotFoundError({
        action: "Refresh the list of connected apps and try again.",
        code: "CONNECTED_APP_NOT_FOUND",
        message: "Connected app not found.",
      }).toJSON(),
      status: 404,
    })
  })
  await page.goto(PATH)
  await page.getByRole("button", { name: /^Revoke Claude/ }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Revoke" })
    .click()

  await expect(page.getByText("Connected app not found.")).toBeVisible()
  await expect(appRows(page)).toHaveText([/^App without a name/])
})

test("says when no app is connected", async ({ page }) => {
  await mockApps(page, [])
  await page.goto(PATH)

  await expect(
    page
      .getByRole("region", { name: "Connected apps" })
      .getByText("No connected apps."),
  ).toBeVisible()
})

test("a list that fails to load offers to try again, and the tokens still show", async ({
  page,
}) => {
  await mockApps(page, [claude])

  let failing = true

  await page.route("**/api/connected-apps", (route) =>
    failing ? route.fulfill({ status: 500 }) : route.fallback(),
  )
  await page.goto(PATH)

  const alert = page.getByRole("alert")

  await expect(alert).toContainText("Could not load the connected apps.", {
    timeout: 15_000,
  })
  await expect(page.getByText("No connected apps.")).toHaveCount(0)
  await expect(tokenRows(page)).toHaveCount(1)
  failing = false
  await alert.getByRole("button", { name: "Try again" }).click()
  await expect(appRows(page)).toHaveCount(1)
})
