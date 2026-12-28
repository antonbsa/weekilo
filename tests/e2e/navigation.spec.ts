import {
  expect,
  type Page,
  type Route,
  signedInEnglishSession,
  test,
  noEventDays,
} from "./fixtures"
import { expectEntryLoaded } from "./open-entry"

const THEME_STORAGE_KEY = "weekilo-theme"

const MAIN_ROUTES = [
  { heading: "Home", path: "/", tab: "Home" },
  { heading: "History", path: "/history", tab: "History" },
  { heading: "Trends", path: "/trends", tab: "Trends" },
  { heading: "Settings", path: "/settings", tab: "Settings" },
] as const

async function mockApi(page: Page, authenticated = true) {
  await page.route("**/api/auth/session", async (route) => {
    await route.fulfill({
      body: JSON.stringify(
        authenticated
          ? signedInEnglishSession
          : {
              action: "Entre novamente para continuar.",
              code: "SESSION_INVALID",
              message: "Sessão inválida ou expirada.",
              name: "UnauthorizedError",
              statusCode: 401,
            },
      ),
      contentType: "application/json",
      status: authenticated ? 200 : 401,
    })
  })
  await page.route("**/api/dashboard/weekly", async (route) => {
    const emptyWeek = {
      weekStartDate: "2026-06-08",
      weekEndDate: "2026-06-14",
      measurementCount: 0,
      isCurrentWeek: true,
      isPartialWeek: true,
      averages: {
        weightKg: null,
        bmi: null,
        bodyFatPercentage: null,
        bodyFatKg: null,
        musclePercentage: null,
        muscleKg: null,
        restingMetabolismKcal: null,
        jointPain: {},
      },
      eventDays: noEventDays,
    }

    await route.fulfill({
      body: JSON.stringify({
        current: emptyWeek,
        previous: { ...emptyWeek, isCurrentWeek: false, isPartialWeek: false },
      }),
      contentType: "application/json",
      status: 200,
    })
  })
  await page.route("**/api/history/weeks*", (route) =>
    route.fulfill({
      body: JSON.stringify({ nextBefore: null, weeks: [] }),
      contentType: "application/json",
      status: 200,
    }),
  )
  await page.route("**/api/measurements?*", async (route) => {
    await route.fulfill({
      body: JSON.stringify({ items: [] }),
      contentType: "application/json",
      status: 200,
    })
  })
  await page.route("**/api/measurements/by-date/*", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        action: "Informe outra data.",
        code: "MEASUREMENT_NOT_FOUND",
        message: "Medida não encontrada.",
        name: "NotFoundError",
        statusCode: 404,
      }),
      contentType: "application/json",
      status: 404,
    })
  })
}

function getToday() {
  const today = new Date()

  return [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, "0"),
    String(today.getDate()).padStart(2, "0"),
  ].join("-")
}

const mainNav = (page: Page) =>
  page.getByRole("navigation", { name: "Main navigation" })

test("bottom bar shows five items in order with the central register button", async ({
  page,
}) => {
  await mockApi(page)
  await page.goto("/")

  const items = mainNav(page).getByRole("link")

  await expect(items).toHaveCount(5)
  await expect(items.nth(0)).toHaveText("Home")
  await expect(items.nth(1)).toHaveText("History")
  await expect(items.nth(2)).toHaveAttribute("aria-label", "Log measurement")
  await expect(items.nth(2)).toHaveText("")
  await expect(items.nth(3)).toHaveText("Trends")
  await expect(items.nth(4)).toHaveText("Settings")
  await expect(items.nth(2)).toHaveAttribute(
    "href",
    `/entry?date=${getToday()}`,
  )

  const position = await mainNav(page).evaluate(
    (element) =>
      getComputedStyle(element.parentElement as HTMLElement).position,
  )

  expect(position).not.toBe("fixed")
})

for (const route of MAIN_ROUTES) {
  test(`deep link ${route.path} works after reload and marks its tab`, async ({
    page,
  }) => {
    await mockApi(page)
    await page.goto(route.path)

    for (const phase of ["load", "reload"]) {
      if (phase === "reload") {
        await page.reload()
      }

      await expect(
        page.getByRole("heading", { level: 1, name: route.heading }),
      ).toBeVisible()
      await expect(mainNav(page).locator('[aria-current="page"]')).toHaveText(
        route.tab,
      )
      await expect(mainNav(page).locator('[aria-current="page"]')).toHaveCount(
        1,
      )
    }
  })
}

test("navigates between tabs and focuses the new page title", async ({
  page,
}) => {
  await mockApi(page)
  await page.goto("/")

  for (const route of [...MAIN_ROUTES].reverse()) {
    await mainNav(page).getByRole("link", { name: route.tab }).click()

    await expect(page).toHaveURL(route.path)
    await expect(
      page.getByRole("heading", { level: 1, name: route.heading }),
    ).toBeFocused()
    await expect(mainNav(page).locator('[aria-current="page"]')).toHaveText(
      route.tab,
    )
  }
})

const tabScrollTop = (page: Page) =>
  page.getByRole("main").evaluate((element) => element.scrollTop)

/** Scrolls the tab content to its end on a screen short enough for every tab to overflow. */
async function scrollToEnd(page: Page) {
  // Retried, since the screen is too short to scroll until its content renders.
  await expect
    .poll(() =>
      page.getByRole("main").evaluate((element) => {
        element.scrollTo(0, element.scrollHeight)

        return element.scrollTop
      }),
    )
    .toBeGreaterThan(0)
}

test("Home opens at the top after Settings was scrolled to the end", async ({
  page,
}) => {
  await page.setViewportSize({ height: 300, width: 390 })
  await mockApi(page)
  await page.goto("/")
  await scrollToEnd(page)
  await mainNav(page).getByRole("link", { name: "Settings" }).click()
  await expect(page).toHaveURL("/settings")
  await scrollToEnd(page)
  await mainNav(page).getByRole("link", { name: "Home" }).click()

  await expect(
    page.getByRole("heading", { level: 1, name: "Home" }),
  ).toBeInViewport()
  expect(await tabScrollTop(page)).toBe(0)
})

for (const route of MAIN_ROUTES) {
  test(`tapping the active ${route.tab} tab scrolls it to the top`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: 200, width: 390 })
    await mockApi(page)
    await page.goto(route.path)
    await expect(
      page.getByRole("heading", { level: 1, name: route.heading }),
    ).toBeVisible()
    await scrollToEnd(page)
    await mainNav(page).getByRole("link", { name: route.tab }).click()

    await expect.poll(() => tabScrollTop(page)).toBe(0)
    await expect(page).toHaveURL(route.path)
  })
}

test("central button opens the registration route without the bar", async ({
  page,
}) => {
  await mockApi(page)
  await page.goto("/")
  await page.getByRole("link", { name: "Log measurement" }).click()

  await expect(page).toHaveURL(`/entry?date=${getToday()}`)
  await expect(page.getByLabel("Weight")).toBeVisible()
  await expect(mainNav(page)).toHaveCount(0)

  await page.reload()
  await expect(page.getByLabel("Weight")).toBeVisible()
  await expect(mainNav(page)).toHaveCount(0)
})

const historyLength = (page: Page) => page.evaluate(() => history.length)

test("switching tabs does not grow browser history", async ({ page }) => {
  await mockApi(page)
  await page.goto("/")

  const before = await historyLength(page)

  for (const route of [...MAIN_ROUTES].reverse()) {
    await mainNav(page).getByRole("link", { name: route.tab }).click()
    await expect(page).toHaveURL(route.path)
  }

  expect(await historyLength(page)).toBe(before)
})

test("registration opened from History returns there without growing history", async ({
  page,
}) => {
  await mockApi(page)
  await page.goto("/history")

  const before = await historyLength(page)

  await page.getByRole("link", { name: "Log measurement" }).click()
  await expectEntryLoaded(page)
  await expect(page).toHaveURL(/\/entry/)
  expect(await historyLength(page)).toBe(before)

  await page.getByRole("button", { name: "Cancel" }).click()
  await expect(page).toHaveURL("/history")
  expect(await historyLength(page)).toBe(before)
})

test("changing the date keeps the origin for Cancel", async ({ page }) => {
  await mockApi(page)
  await page.goto("/trends")
  await page.getByRole("link", { name: "Log measurement" }).click()
  await expectEntryLoaded(page)
  await page.getByRole("button", { name: "Previous day" }).click()
  await page.waitForURL(
    (url) =>
      url.pathname === "/entry" && url.searchParams.get("date") !== getToday(),
  )
  await page.getByRole("button", { name: "Cancel" }).click()

  await expect(page).toHaveURL("/trends")
})

test("hides the bar on the login screen", async ({ page }) => {
  await mockApi(page, false)
  await page.goto("/history")

  await expect(
    page.getByRole("link", { name: "Sign in with GitHub" }),
  ).toBeVisible()
  await expect(mainNav(page)).toHaveCount(0)
})

test("unknown paths show the not-found screen without the bar", async ({
  page,
}) => {
  await mockApi(page)
  await page.goto("/rota-inexistente")

  await expect(
    page.getByRole("heading", { name: "Page not found" }),
  ).toBeVisible()
  await expect(mainNav(page)).toHaveCount(0)
})

test("a screen that breaks shows a translated message, and Reload recovers it", async ({
  page,
}) => {
  await mockApi(page)

  // A body of the wrong shape breaks Home while it renders.
  const breakHome = (route: Route) => route.fulfill({ json: { current: {} } })

  await page.route("**/api/dashboard/weekly", breakHome)
  await page.goto("/")

  await expect(
    page.getByRole("heading", { name: "Something went wrong" }),
  ).toBeVisible()
  await expect(page.getByText("Unexpected Application Error!")).toHaveCount(0)
  // The broken data is written to the device a moment after it arrives, and must not break the reload too.
  await page.waitForTimeout(1500)
  await page.unroute("**/api/dashboard/weekly", breakHome)
  await page.getByRole("button", { name: "Reload" }).click()

  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible()
})

test("the app reports where it broke, once and without the data that broke it", async ({
  page,
}) => {
  const reports: unknown[] = []

  await mockApi(page)
  await page.route("**/api/client-errors", (route) => {
    reports.push(route.request().postDataJSON())

    return route.fulfill({ json: { ok: true } })
  })
  await page.route("**/api/dashboard/weekly", (route) =>
    route.fulfill({ json: { current: { note: "Slept badly" } } }),
  )
  await page.goto("/")
  await expect(
    page.getByRole("heading", { name: "Something went wrong" }),
  ).toBeVisible()
  await expect.poll(() => reports).toHaveLength(1)

  await page.evaluate(() => {
    // As thrown by the app's own code, once from a timer and once from a promise.
    const broken = Object.assign(new RangeError("Slept badly"), {
      stack: `RangeError\n at ${location.origin}/assets/index-abc.js:1:2`,
    })

    setTimeout(() => {
      throw broken
    })
    Object.assign(window, { rejected: Promise.reject(broken) })
  })
  await expect.poll(() => reports).toHaveLength(2)

  expect(reports).toEqual([
    {
      frames: expect.arrayContaining([
        expect.stringMatching(/^[\w-]+\.js:\d+:\d+$/),
      ]),
      kind: "crash",
      name: "TypeError",
      path: "/",
    },
    {
      frames: ["index-abc.js:1:2"],
      kind: "uncaught",
      name: "RangeError",
      path: "/",
    },
  ])
})

test("Reload on a broken screen keeps the stored data without a network", async ({
  page,
}) => {
  await mockApi(page)
  await page.goto("/")
  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible()
  await page.route("**/api/history/weeks*", (route) =>
    route.fulfill({ json: { nextBefore: null, weeks: null } }),
  )
  await page.goto("/history")

  const reload = page.getByRole("button", { name: "Reload" })

  await expect(reload).toBeVisible()
  // The data is written to the device a moment after it arrives.
  await page.waitForTimeout(1500)

  // Only the API goes away: with the whole network off, the page itself couldn't load without its worker.
  await page.route("**/api/**", (route) => route.abort("internetdisconnected"))
  await page.evaluate(() =>
    Object.defineProperty(navigator, "onLine", { get: () => false }),
  )

  const loaded = page.waitForEvent("load")

  await reload.click()
  await loaded
  await page.goto("/")

  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible()
})

test("a stored theme preference is applied before React mounts", async ({
  page,
}) => {
  await mockApi(page)
  await page.goto("/")
  await page.evaluate(
    (key) => localStorage.setItem(key, "dark"),
    THEME_STORAGE_KEY,
  )

  // Abort the app bundle so only the inline script in index.html can set the attribute.
  await page.route("**/*", (route) =>
    route.request().resourceType() === "script"
      ? route.abort()
      : route.fallback(),
  )
  await page.reload()

  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark")
  await expect(page.locator("#root")).toBeEmpty()
})

test("a stored theme preference persists across reloads and drives the theme", async ({
  page,
}) => {
  await mockApi(page)
  await page.emulateMedia({ colorScheme: "dark" })
  await page.goto("/")
  await page.evaluate(
    (key) => localStorage.setItem(key, "light"),
    THEME_STORAGE_KEY,
  )
  await page.reload()

  await expect(page.locator("html")).toHaveAttribute("data-theme", "light")
  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    "oklch(0.97 0 0)",
  )

  await page.reload()
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light")
})

test("system mode follows the OS theme live", async ({ page }) => {
  await mockApi(page)
  await page.emulateMedia({ colorScheme: "light" })
  await page.goto("/")

  await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.*/)
  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    "oklch(0.97 0 0)",
  )

  await page.emulateMedia({ colorScheme: "dark" })

  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    "oklch(0.18 0 0)",
  )

  await page.emulateMedia({ colorScheme: "light" })
})
