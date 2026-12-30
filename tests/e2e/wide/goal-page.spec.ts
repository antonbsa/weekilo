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

test("the line over the chart says the way to the target, and how a past goal ended", async ({
  page,
}) => {
  await page.setViewportSize({ height: 900, width: 1440 })
  await mockGoalApi(page, {
    ...GOALS,
    history: [
      { ...HISTORY[0], id: "short", targetWeightKg: 72 },
      { ...HISTORY[1], id: "reached", targetWeightKg: 75 },
    ],
    points: [
      trendPoint("2025-01-28", 74),
      trendPoint("2025-02-28", 74),
      trendPoint("2026-06-12", 79),
    ],
  })

  const card = page
    .getByRole("group")
    .filter({ has: page.getByTestId("goal-chart") })

  await page.goto("/goal")
  await expect(card).toContainText("80.0 kg")
  await expect(card).toContainText("7.0 kg to go")
  await expect(card).toContainText("79.0 kg")
  await expect(card).toContainText("72.0 kg")

  await page.goto("/goal/short")
  await expect(card).toContainText("On 01/0180.0 kg")
  await expect(card).toContainText("On 01/2874.0 kg")
  await expect(card).toContainText("Target72.0 kg")
  await expect(card.getByTestId(/^way-/)).toHaveCount(2)

  await page.goto("/goal/reached")
  await expect(card).toContainText("Target75.0 kg")
  await expect(card.getByTestId(/^way-/)).toHaveCount(1)
})

test("offline, the goals still open and nothing can change them", async ({
  context,
  page,
}) => {
  await mockGoalApi(page, GOALS)
  await page.goto("/goal")
  await expect(page.getByRole("button", { name: "Adjust" })).toBeEnabled()

  await context.setOffline(true)

  for (const name of ["Adjust", "New goal", "End goal"]) {
    await expect(page.getByRole("button", { name })).toBeDisabled()
  }

  await page.locator("[data-slot=previous-goal]").first().click()
  await expect(page).toHaveURL(`/goal/past-${LAST}`)
  await expect(page.getByTestId("goal-chart")).toBeVisible()
  await expect(page.getByRole("button", { name: "Delete goal" })).toBeDisabled()
})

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

test("deleting a past goal takes its line off Home's charts", async ({
  page,
}) => {
  await mockGoalApi(page, {
    ...GOALS,
    history: [
      {
        ...ACTIVE_GOAL,
        endDate: "2026-05-31",
        id: "spring",
        startDate: "2026-05-01",
      },
    ],
    points: ["2026-05-01", "2026-05-12", "2026-05-25", "2026-06-12"].map(
      (date) => trendPoint(date, 79),
    ),
  })
  await page.goto("/")

  const lines = page.getByTestId("goal-line")

  await expect(lines).toHaveCount(2)
  await page.getByRole("button", { name: /see your goal/ }).click()
  await page.locator("[data-slot=previous-goal]").click()
  await page.getByRole("button", { name: "Delete goal" }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { exact: true, name: "Delete" })
    .click()
  await expect(page).toHaveURL("/goal")
  await expect(page.locator("[data-slot=previous-goal]")).toHaveCount(0)

  await page.getByRole("link", { name: "Home" }).click()
  await expect(lines).toHaveCount(1)
})
