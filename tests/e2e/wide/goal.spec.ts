import type { Goal } from "../../../contracts/goals"
import type { TrendPoint } from "../../../contracts/trends"
import { addDays } from "../../../domain/date"
import {
  expect,
  type Locator,
  type Page,
  type Route,
  signedInEnglishSession,
  test,
} from "../fixtures"
import { animationsEnd } from "../waits"

// Headless Chromium hides the scrollbar a desktop draws, which takes width from the page.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } })

const NARROW = { height: 720, width: 1023 }
const WIDE = { height: 720, width: 1024 }
const WIDER = { height: 900, width: 1440 }

const TODAY = "2026-06-12"

const GOAL: Goal = {
  deadline: "2026-07-31",
  endDate: null,
  id: "g1",
  startBodyFatPercentage: null,
  startDate: "2026-04-13",
  startMusclePercentage: null,
  startWaistCm: null,
  startWeightKg: 80,
  targetBodyFatPercentage: null,
  targetMusclePercentage: null,
  targetWaistCm: null,
  targetWeightKg: 72,
  toleranceKg: null,
  type: "lose",
  weeklyRateKg: null,
}

/** A weight a day from 80 kg, 60 days ago, to 77 kg today. */
const POINTS: TrendPoint[] = Array.from({ length: 61 }, (_, index) => ({
  alcohol: null,
  bmi: null,
  bodyFatPercentage: null,
  date: addDays(TODAY, index - 60),
  disposition: null,
  energy: null,
  jointPain: {},
  musclePercentage: null,
  offProtocol: null,
  restingMetabolismKcal: null,
  sick: null,
  sleepHours: null,
  waistCm: null,
  weightKg: Math.round((80 - index * 0.05) * 100) / 100,
}))

const json = (route: Route, body: unknown) =>
  route.fulfill({
    body: JSON.stringify(body),
    contentType: "application/json",
  })

async function mockGoal(
  page: Page,
  {
    goal = GOAL,
    points = POINTS,
    weightAtStart = 80,
  }: {
    goal?: Goal | null
    points?: TrendPoint[]
    /** What the records say now, which can differ from the weight the goal stored. */
    weightAtStart?: number
  } = {},
) {
  await page.clock.setFixedTime(new Date(2026, 5, 12, 12))
  await page.route("**/api/auth/session", (route) =>
    json(route, signedInEnglishSession),
  )
  await page.route("**/api/trends", (route) => json(route, { points }))
  // A regex, since the glob "**/api/goal" doesn't match a `?startDate=` query
  await page.route(/\/api\/goal(\?.*)?$/, (route) =>
    json(route, {
      goal,
      minStart: null,
      startReference: {
        bodyFatPercentage: 22,
        musclePercentage: null,
        waistCm: 90,
        weightKg: route.request().url().includes("startDate")
          ? weightAtStart
          : 77.2,
      },
    }),
  )
}

const sidebar = (page: Page) => page.locator('[data-slot="sidebar"]')
const form = (page: Page) => page.locator("#goal-form")
const summary = (page: Page) =>
  page.getByRole("group", { name: "Goal summary" })
const chart = (page: Page) => page.getByTestId("goal-chart")
const weight = (page: Page) => form(page).getByLabel("Target weight")

async function box(locator: Locator) {
  const bounds = await locator.boundingBox()

  if (!bounds) {
    throw new Error("The element is not rendered")
  }

  return bounds
}

test("the form sits beside its chart, with the sidebar and both actions in the header", async ({
  page,
}) => {
  await mockGoal(page)
  await page.goto("/goal/edit")
  await expect(chart(page)).toBeVisible()

  await expect(
    sidebar(page).getByRole("link", { name: "Settings" }),
  ).toHaveAttribute("aria-current", "page")
  await expect(page.locator('[data-slot="tab-bar"]')).toHaveCount(0)

  const header = page.getByRole("banner")

  await expect(
    header.getByRole("heading", { level: 1, name: "Edit goal" }),
  ).toBeFocused()
  await expect(header.getByRole("button", { name: "Cancel" })).toBeVisible()
  await expect(header.getByRole("button", { name: "Save" })).toBeVisible()

  for (const size of [WIDE, WIDER]) {
    await page.setViewportSize(size)
    await animationsEnd(page.locator("body"))
    await expect
      .poll(async () => {
        const plot = await box(chart(page))
        const card = await box(summary(page))

        return card.width - plot.width
      })
      .toBe(32)

    const fields = await box(form(page))
    const card = await box(summary(page))

    expect(fields.width).toBe(400)
    expect(card.x).toBe(fields.x + fields.width + 16)
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0)
  }
})

test("the summary compares the start, today's average and the target", async ({
  page,
}) => {
  await mockGoal(page)
  await page.setViewportSize(WIDER)
  await page.goto("/goal/edit")

  await expect(summary(page)).toContainText("On 04/1380.0 kg")
  await expect(summary(page)).toContainText("Current, 5.2 kg to go77.2 kg")
  await expect(summary(page)).toContainText("Target by 07/3172.0 kg")
  await expect(
    summary(page).locator('[data-slot="overview-status"]'),
  ).toHaveText("Behind")
  await expect(summary(page).getByTestId("way-walked")).toBeVisible()
  await expect(summary(page).getByTestId("way-left")).toBeVisible()

  // Without room for the start, only what is left stays.
  await page.setViewportSize(WIDE)
  await expect(summary(page).getByTestId("way-walked")).toHaveCount(0)
  await expect(summary(page).getByTestId("way-left")).toBeVisible()
})

test("a goal left as saved keeps its stored start, as Home does", async ({
  page,
}) => {
  await mockGoal(page, { weightAtStart: 83 })
  await page.setViewportSize(WIDER)
  await page.goto("/goal/edit")

  // Once the start date's weight is in, a changed target starts from it.
  await weight(page).press("End")
  await weight(page).press("Backspace")
  await weight(page).pressSequentially("5")
  await expect(summary(page)).toContainText("On 04/1383.0 kg")

  await weight(page).press("Backspace")
  await weight(page).pressSequentially("0")
  await expect(summary(page)).toContainText("On 04/1380.0 kg")
  await expect(
    summary(page).locator('[data-slot="overview-status"]'),
  ).toHaveText("Behind")
})

test("a passed deadline keeps the target's ring on its own day", async ({
  page,
}) => {
  await mockGoal(page, { goal: { ...GOAL, deadline: "2026-06-01" } })
  await page.goto("/goal/edit")
  await expect(summary(page)).toContainText("Deadline passed")
  await animationsEnd(page.locator("body"))

  const ring = await box(chart(page).getByTestId("goal-target"))
  const current = await box(chart(page).getByTestId("current-weight"))

  expect(ring.x + ring.width).toBeLessThan(current.x)
})

test("a saved goal is drawn before the weight of its start date loads", async ({
  page,
}) => {
  await mockGoal(page)
  await page.route("**/api/goal?startDate=*", () => {
    // Never answered.
  })
  await page.goto("/goal/edit")

  await expect(chart(page).getByTestId("goal-line")).toHaveCount(1)
  await expect(summary(page)).toContainText("Target by 07/3172.0 kg")
})

test("the chart follows the form, but not a target still being typed", async ({
  page,
}) => {
  await mockGoal(page, { goal: null })
  await page.setViewportSize(WIDER)
  await page.goto("/goal/edit")
  await expect(chart(page)).toBeVisible()

  const goalLine = chart(page).getByTestId("goal-line")

  const wayLeft = summary(page).getByTestId("way-left")

  await expect(goalLine).toHaveCount(0)
  await expect(wayLeft).toHaveCount(0)
  await weight(page).pressSequentially("720")
  await expect(summary(page)).toContainText("Target72.0 kg")
  await expect(goalLine).toHaveCount(1)
  await expect(wayLeft).toBeVisible()
  await form(page).getByRole("radio", { exact: true, name: "Pace" }).click()
  await form(page).getByLabel("Weekly pace").pressSequentially("100")
  // 5.2 kg at 1 kg a week: 37 days
  await expect(summary(page)).toContainText("Target by 07/19")
  // On its first day a goal isn't judged, and its start is the current weight.
  await expect(
    summary(page).locator('[data-slot="overview-status"]'),
  ).toHaveCount(0)
  await expect(summary(page)).not.toContainText("On 06/12")

  await weight(page).press("End")
  await weight(page).press("Backspace")
  await expect(summary(page)).toContainText("Target— kg")
  await expect(goalLine).toHaveCount(0)
})

test("Maintain draws its range", async ({ page }) => {
  await mockGoal(page, {
    goal: {
      ...GOAL,
      deadline: null,
      targetWeightKg: 77,
      toleranceKg: 1,
      type: "maintain",
    },
  })
  await page.setViewportSize(WIDER)
  await page.goto("/goal/edit")

  await expect(chart(page).getByTestId("goal-band")).toBeVisible()
  await expect(summary(page)).toContainText("Target ± 1.077.0 kg")
  await expect(summary(page)).toContainText("In range")
  await expect(summary(page).getByTestId("way-left")).toHaveCount(0)
  await expect(summary(page)).not.toContainText("On 04/13")
})

test("pointing at the chart reads a day, and leaving it clears the reading", async ({
  page,
}) => {
  await mockGoal(page)
  await page.goto("/goal/edit")
  await expect(chart(page)).toBeVisible()
  await animationsEnd(page.locator("body"))

  const mark = chart(page).getByTestId("day-mark")
  const { height, width, x, y } = await box(chart(page))

  await expect(mark).toHaveCount(0)
  await page.mouse.move(x + 40, y + height / 2)
  await expect(mark).toHaveCount(1)
  await expect(chart(page)).toContainText("80.0 kg")
  await expect(chart(page)).toContainText("Mon 04/13")

  // Past today there is only the goal, so the last recorded day stays the nearest.
  await page.mouse.move(x + width - 10, y + height / 2)
  await expect(chart(page)).toContainText("77.0 kg")
  await expect(chart(page)).toContainText("Fri 06/12")

  await page.mouse.move(x + width / 2, y - 60)
  await expect(mark).toHaveCount(0)
})

test("the header and the chart stay in view while the form scrolls", async ({
  page,
}) => {
  await mockGoal(page)
  await page.goto("/goal/edit")
  await expect(chart(page)).toBeVisible()
  await animationsEnd(page.locator("body"))

  const before = await box(chart(page))

  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await expect(form(page).getByRole("textbox").last()).toBeInViewport()
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100)

  await expect(chart(page)).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole("button", { name: "Save" })).toBeInViewport()
  expect((await box(chart(page))).y).toBeLessThanOrEqual(before.y)
})

test("crossing the limit keeps the field being typed in", async ({ page }) => {
  await mockGoal(page)
  await page.goto("/goal/edit")
  await weight(page).click()
  await weight(page).press("End")
  await weight(page).press("Backspace")
  await weight(page).pressSequentially("5")

  await page.setViewportSize(NARROW)
  await expect(sidebar(page)).toHaveCount(0)
  await expect(chart(page)).toHaveCount(0)
  await expect(summary(page)).toContainText("7.5 kg to target")
  await expect(weight(page)).toHaveValue("72.5")
  await expect(weight(page)).toBeFocused()

  await page.setViewportSize(WIDE)
  await expect(chart(page)).toBeVisible()
  await expect(weight(page)).toHaveValue("72.5")
  await expect(weight(page)).toBeFocused()
})

test("the form works without the chart, which can be loaded again", async ({
  page,
}) => {
  await mockGoal(page)
  await page.route("**/api/trends", (route) => route.fulfill({ status: 500 }))
  await page.goto("/goal/edit")

  const retry = summary(page).getByRole("button", { name: "Try again" })

  // The query gives up only after its own retries.
  await expect(retry).toBeVisible({ timeout: 15000 })
  await expect(weight(page)).toHaveValue("72.0")

  await page.unroute("**/api/trends")
  await page.route("**/api/trends", (route) => json(route, { points: POINTS }))
  await retry.click()
  await expect(chart(page)).toBeVisible()
})

test("the new goal's address keeps the sidebar and the chart", async ({
  page,
}) => {
  await mockGoal(page)
  await page.goto("/goal/new")
  await expect(chart(page)).toBeVisible()

  await expect(
    sidebar(page).getByRole("link", { name: "Settings" }),
  ).toHaveAttribute("aria-current", "page")
})
