import type { Goal } from "../../../contracts/goals"
import {
  expect,
  listedMeasurement,
  type Locator,
  test,
  trendPoint,
} from "../fixtures"
import { ACTIVE_GOAL, mockGoalApi } from "../goal-mock"
import { animationsEnd } from "../waits"

const SIZES = [
  { height: 720, width: 1024 },
  { height: 900, width: 1440 },
]

/** Enough goals before the active one for the page to scroll. */
const HISTORY: Goal[] = Array.from({ length: 8 }, (_, index) => ({
  ...ACTIVE_GOAL,
  endDate: `2025-0${index + 1}-28`,
  id: `past-${index + 1}`,
  startDate: `2025-0${index + 1}-01`,
}))
const LAST = HISTORY.length

const GOALS = {
  history: HISTORY,
  initial: { ...ACTIVE_GOAL, deadline: "2026-07-31" },
  points: [
    trendPoint("2025-08-01", 80),
    trendPoint("2025-08-28", 74),
    trendPoint("2026-06-12", 79),
  ],
  records: [listedMeasurement("2026-06-12", 79)],
}

async function box(locator: Locator) {
  const bounds = await locator.boundingBox()

  if (!bounds) {
    throw new Error("The element is not rendered")
  }

  return bounds
}

for (const path of ["/goal", `/goal/past-${LAST}`]) {
  test(`${path} keeps a 400px column beside its summary and chart`, async ({
    page,
  }) => {
    await mockGoalApi(page, GOALS)
    await page.goto(path)

    const chart = page.getByTestId("goal-chart")
    const card = page.getByRole("group").filter({ has: chart })
    const details = page
      .locator("section[aria-labelledby=active-goal-title], main dl")
      .first()

    await expect(chart).toBeVisible()
    await expect(
      page
        .locator("[data-slot=sidebar]")
        .getByRole("link", { name: "Settings" }),
    ).toHaveAttribute("aria-current", "page")

    for (const size of SIZES) {
      await page.setViewportSize(size)
      await animationsEnd(page.locator("body"))

      const right = await box(card)
      const left = await box(details)

      expect(right.x - left.x).toBeGreaterThanOrEqual(400)
      expect(right.x - left.x).toBeLessThanOrEqual(416)
      expect(right.width).toBeGreaterThan(300)
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
      ).toBe(0)
    }
  })
}

test("the chart stays in view while the previous goals scroll", async ({
  page,
}) => {
  await mockGoalApi(page, GOALS)
  await page.goto("/goal")

  const rows = page
    .getByRole("region", { name: "Previous goals" })
    .getByRole("link")

  await expect(rows).toHaveCount(LAST)
  await expect(page.getByTestId("goal-chart")).toBeVisible()
  await expect(page.getByRole("button", { name: "Adjust" })).toBeVisible()
  await animationsEnd(page.locator("body"))
  await rows.last().scrollIntoViewIfNeeded()

  await expect(rows.last()).toBeInViewport()
  await expect(page.getByTestId("goal-chart")).toBeInViewport({ ratio: 1 })
})

test("Home's card opens the goal page, which leads back Home", async ({
  page,
}) => {
  await mockGoalApi(page, GOALS)
  await page.goto("/")
  await page.getByRole("button", { name: /see your goal/ }).click()
  await expect(page.getByTestId("goal-chart")).toBeVisible()
  await expect(page).toHaveURL("/goal")

  await page.getByRole("link", { name: "Back" }).click()
  await expect(page).toHaveURL("/")
})
