import type { Goal } from "../../contracts/goals"
import { addDays } from "../../domain/date"
import {
  expect,
  type Locator,
  listedMeasurement,
  type Page,
  test,
  trendPoint,
} from "./fixtures"
import { ACTIVE_GOAL, mockGoalApi, NOW } from "./goal-mock"
import { animationsEnd, cacheStored } from "./waits"

/** Lose from 80 to 72 kg by the end of July, with every secondary target. */
const GOAL: Goal = {
  ...ACTIVE_GOAL,
  deadline: "2026-07-31",
  startBodyFatPercentage: 24,
  startMusclePercentage: 40,
  startWaistCm: 92,
  targetBodyFatPercentage: 18,
  targetMusclePercentage: 42,
  targetWaistCm: 85,
}

/** Ended short of its target, with a target met, one not met and one never recorded. */
const SHORT: Goal = {
  ...ACTIVE_GOAL,
  deadline: "2026-05-20",
  endDate: "2026-05-31",
  id: "short",
  startBodyFatPercentage: 26,
  startDate: "2026-04-01",
  startMusclePercentage: 39,
  startWeightKg: 84,
  targetBodyFatPercentage: 24,
  targetMusclePercentage: 41,
  targetWaistCm: 85,
  targetWeightKg: 78,
}

const REACHED: Goal = {
  ...ACTIVE_GOAL,
  endDate: "2026-03-31",
  id: "reached",
  startDate: "2026-02-01",
  startWeightKg: 88,
  targetWeightKg: 84.5,
  weeklyRateKg: 0.5,
}

/** Ended with nothing recorded in its last 7 days. */
const EMPTY: Goal = {
  ...ACTIVE_GOAL,
  endDate: "2026-01-31",
  id: "empty",
  startDate: "2026-01-01",
  startWeightKg: 88,
  targetWeightKg: 88,
  toleranceKg: 1,
  type: "maintain",
}

const HISTORY = [EMPTY, REACHED, SHORT]

const body = { bodyFatPercentage: 23.5, musclePercentage: 40 }
const POINTS = [
  trendPoint("2026-01-02", 88),
  trendPoint("2026-02-01", 88),
  trendPoint("2026-03-31", 84),
  trendPoint("2026-04-01", 84),
  trendPoint("2026-05-30", 80, body),
  trendPoint("2026-05-31", 80, body),
  trendPoint("2026-06-12", 79, { ...body, waistCm: 90 }),
]
const RECORDS = [listedMeasurement("2026-06-12", 79, { ...body, waistCm: 90 })]
const ALL = {
  history: HISTORY,
  initial: GOAL,
  points: POINTS,
  records: RECORDS,
}

const chart = (page: Page) => page.getByTestId("goal-chart")
const goalCard = (page: Page) =>
  page.locator("section[aria-labelledby=active-goal-title]")
const previousGoals = (page: Page) =>
  page.getByRole("region", { name: "Previous goals" })
const rows = (page: Page) => previousGoals(page).getByRole("link")
const back = (page: Page) => page.getByRole("link", { name: "Back" })
const title = (page: Page, name: string) =>
  page.getByRole("heading", { level: 1, name })
const homeCard = (page: Page) =>
  page.getByRole("region", { name: "Last 7 days" })
const result = (page: Page, name: string) =>
  page
    .locator("[data-slot=goal-result]")
    .filter({ has: page.getByRole("heading", { name }) })

const top = async (locator: Locator) => (await locator.boundingBox())!.y

test("the page shows the active goal, its chart, its actions and the previous goals, in that order", async ({
  page,
}) => {
  await mockGoalApi(page, ALL)
  await page.goto("/goal")

  await expect(title(page, "Goal")).toBeFocused()
  await expect(goalCard(page)).toContainText("Lose · 72.0 kg")
  await expect(goalCard(page)).toContainText("7-day average79.0 kg")
  await expect(goalCard(page)).toContainText("7.0 kg to go in 49 days")
  await expect(goalCard(page)).toContainText("Behind")
  await expect(goalCard(page)).toContainText("Goal start06/01/2026")
  await expect(goalCard(page)).toContainText("Deadline07/31/2026")
  await expect(
    goalCard(page).locator("[data-slot=overview-secondary]"),
  ).toHaveCount(3)
  await expect(chart(page).getByTestId("goal-line")).toHaveCount(1)
  await expect(rows(page)).toHaveCount(3)
  await animationsEnd(page.locator("body"))

  const order = [
    goalCard(page),
    chart(page),
    page.getByRole("button", { name: "Adjust" }),
    page.getByRole("button", { name: "End goal" }),
    previousGoals(page),
  ]
  const tops = await Promise.all(order.map(top))

  expect(tops).toEqual([...tops].sort((a, b) => a - b))
  // Still part of Settings, as its row there opens it.
  await expect(
    page.locator("[data-slot=tab-bar]").getByRole("link", { name: "Settings" }),
  ).toHaveAttribute("aria-current", "page")
})

test("the previous goals are listed newest first, with how each ended", async ({
  page,
}) => {
  await mockGoalApi(page, ALL)
  await page.goto("/goal")

  await expect(rows(page)).toHaveText([
    "Lose · 78.0 kg04/01/2026 to 05/31/2026From 84.0 to 80.0 kg2.0 kg to go",
    "Lose · 84.5 kg02/01/2026 to 03/31/2026From 88.0 to 84.0 kgGoal reached",
    "Maintain · 88.0 kg01/01/2026 to 01/31/2026From 88.0 kgNo data at the end",
  ])
})

test("without an active goal the page offers to set one, above the previous goals", async ({
  page,
}) => {
  await mockGoalApi(page, { ...ALL, initial: null })
  await page.goto("/goal")

  const set = page.getByRole("button", { name: "Set goal" })

  await expect(rows(page)).toHaveCount(3)
  expect(await top(set)).toBeLessThan(await top(previousGoals(page)))
  await expect(page.getByRole("button", { name: "End goal" })).toHaveCount(0)
  await expect(chart(page)).toHaveCount(0)

  await set.click()
  await expect(page).toHaveURL("/goal/new")
})

test("without any goal there is only the button to set one", async ({
  page,
}) => {
  await mockGoalApi(page)
  await page.goto("/goal")

  await expect(page.getByRole("button", { name: "Set goal" })).toBeVisible()
  await expect(previousGoals(page)).toHaveCount(0)
})

test("a past goal shows its result, its period, its chart and its other targets", async ({
  page,
}) => {
  await mockGoalApi(page, ALL)
  await page.goto("/goal")
  await rows(page).first().click()

  await expect(page).toHaveURL("/goal/short")
  await expect(title(page, "Lose · 78.0 kg")).toBeFocused()
  await expect(result(page, "Weight")).toHaveText(
    "Weight2.0 kg to goStart84.0 kgFinal80.0 kgTarget78.0 kg",
  )
  await expect(page.locator("main")).toContainText(
    "Period04/01/2026 to 05/31/2026",
  )
  await expect(page.locator("main")).toContainText("Duration61 days")
  await expect(page.locator("main")).toContainText("Deadline05/20/2026")
  await expect(chart(page)).toHaveAccessibleName(
    "Weight chart from 04/01/2026 to 05/31/2026",
  )
  await expect(chart(page).getByTestId("goal-line")).toHaveCount(1)
  await expect(chart(page)).not.toContainText("Today")
  await expect(result(page, "Body fat")).toHaveText(
    "Body fatGoal reachedStart26.0 %Final23.5 %Target24.0 %",
  )
  await expect(result(page, "Muscle")).toHaveText(
    "Muscle1.0 p.p. to goStart39.0 %Final40.0 %Target41.0 %",
  )
  await expect(result(page, "Waist")).toHaveText(
    "WaistNo data at the endStart— cmFinal— cmTarget85.0 cm",
  )

  await back(page).click()
  await expect(page).toHaveURL("/goal")
  await expect(rows(page)).toHaveCount(3)
})

test("a past Maintain goal shows its tolerance and its range", async ({
  page,
}) => {
  await mockGoalApi(page, {
    history: [EMPTY],
    points: [trendPoint("2026-01-30", 90)],
  })
  await page.goto("/goal/empty")

  await expect(result(page, "Weight")).toContainText("Out of range")
  await expect(page.locator("main")).toContainText("Tolerance± 1.0 kg")
  await expect(chart(page).getByTestId("goal-band")).toBeVisible()
})

test("a past goal with a pace shows the pace and the date it implied", async ({
  page,
}) => {
  await mockGoalApi(page, ALL)
  await page.goto("/goal/reached")

  await expect(page.locator("main")).toContainText("Weekly pace0.50 kg")
  await expect(page.locator("main")).toContainText("Deadline03/22/2026")
})

test("an unknown goal says it wasn't found and leads back to the goals", async ({
  page,
}) => {
  await mockGoalApi(page, ALL)
  await page.goto("/goal/nope")

  await expect(title(page, "Goal not found")).toBeVisible()
  await page.getByRole("button", { name: "See your goals" }).click()
  await expect(page).toHaveURL("/goal")
  await expect(goalCard(page)).toBeVisible()
})

test("the active goal's own address opens the goal page", async ({ page }) => {
  await mockGoalApi(page, ALL)
  await page.goto("/goal/g1")

  await expect(page).toHaveURL("/goal")
  await expect(goalCard(page)).toBeVisible()
})

test("ending the goal asks first, then lists it among the previous ones", async ({
  page,
}) => {
  const mock = await mockGoalApi(page, ALL)

  await page.goto("/goal")
  await page.getByRole("button", { name: "End goal" }).click()

  const dialog = page.getByRole("alertdialog", { name: "End goal?" })

  await dialog.getByRole("button", { name: "Cancel" }).click()
  expect(mock.deletes()).toBe(0)

  await page.getByRole("button", { name: "End goal" }).click()
  await dialog.getByRole("button", { exact: true, name: "End" }).click()

  await expect(
    page.locator("[data-slot=toast-region]").getByRole("status"),
  ).toHaveText("Goal ended.")
  await expect(page).toHaveURL("/goal")
  await expect(page.getByRole("button", { name: "Set goal" })).toBeVisible()
  await expect(rows(page)).toHaveCount(4)
  await expect(rows(page).first()).toContainText(
    "Lose · 72.0 kg06/01/2026 to 06/11/2026",
  )
  expect(mock.deletes()).toBe(1)
})

test("a goal that fails to end stays, with the error", async ({ page }) => {
  await mockGoalApi(page, ALL)
  await page.route("**/api/goal", (route) =>
    route.request().method() === "DELETE"
      ? route.fulfill({ status: 500 })
      : route.fallback(),
  )
  await page.goto("/goal")
  await page.getByRole("button", { name: "End goal" }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { exact: true, name: "End" })
    .click()

  await expect(page.getByRole("alert")).toBeVisible()
  await expect(page.getByRole("alertdialog")).toHaveCount(0)
  await expect(goalCard(page)).toBeVisible()
})

test("ending the goal that fails after the user left still says so", async ({
  page,
}) => {
  await mockGoalApi(page, ALL)
  await page.route("**/api/goal", async (route) => {
    if (route.request().method() !== "DELETE") {
      return route.fallback()
    }

    await new Promise((resolve) => setTimeout(resolve, 1000))

    return route.fulfill({ status: 503 })
  })
  await page.goto("/settings/fields")
  await back(page).click()
  await page.getByRole("button", { name: /^Goal/ }).click()
  await page.getByRole("button", { name: "End goal" }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { exact: true, name: "End" })
    .click()
  await page.evaluate(() => history.back())
  await expect(page).toHaveURL("/settings/fields")
  await expect(page.getByRole("alert")).toHaveCount(0)

  await expect(page.getByRole("alert")).toBeVisible()
})

test("a new goal moves the current one to the previous ones", async ({
  page,
}) => {
  await mockGoalApi(page, ALL)
  await page.goto("/goal")
  await page.getByRole("button", { name: "New goal" }).click()
  await page.getByLabel("Target weight").pressSequentially("700")
  await page.getByRole("button", { name: "Save" }).click()
  await page.getByRole("button", { name: "End and save" }).click()

  await expect(page).toHaveURL("/goal")
  await expect(goalCard(page)).toContainText("Lose · 70.0 kg")
  await expect(rows(page).first()).toContainText(
    "Lose · 72.0 kg06/01/2026 to 06/11/2026",
  )
})

test("Home's card opens the goal from anywhere but its info button, and every way back leads Home", async ({
  page,
}) => {
  await mockGoalApi(page, ALL)
  await page.goto("/")

  const card = homeCard(page)

  // One button for the goal, and the info button.
  await expect(card.getByRole("button")).toHaveCount(2)
  await expect(card.getByRole("link")).toHaveCount(0)

  await card.getByRole("button", { name: "How to read this card" }).click()
  await expect(page.getByRole("dialog")).toBeVisible()
  await expect(page).toHaveURL("/")
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toHaveCount(0)

  await animationsEnd(page.locator("body"))

  const { height, width } = (await card.boundingBox())!

  for (const position of [
    { x: 8, y: height - 8 },
    // The weight track, whose parts are positioned too.
    { x: width / 2, y: 185 },
  ]) {
    await card.click({ position })
    await expect(goalCard(page)).toBeVisible()
    await expect(page).toHaveURL("/goal")
    await back(page).click()
    await expect(card).toBeVisible()
    await expect(page).toHaveURL("/")
  }

  const open = card.getByRole("button", { name: /see your goal/ })

  await open.focus()
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL("/goal")

  // The way back survives the pages opened over this one.
  await page.getByRole("button", { name: "Adjust" }).click()
  await page.getByRole("button", { name: "Cancel" }).click()
  await expect(goalCard(page)).toBeVisible()
  await rows(page).first().click()
  await expect(title(page, "Lose · 78.0 kg")).toBeVisible()
  await back(page).click()
  await expect(goalCard(page)).toBeVisible()
  await back(page).click()
  await expect(page).toHaveURL("/")
})

test("after the deadline Home's card opens the goal the same way", async ({
  page,
}) => {
  await mockGoalApi(page, {
    ...ALL,
    initial: { ...GOAL, deadline: "2026-06-10" },
  })
  await page.goto("/")
  await expect(homeCard(page)).toContainText("Deadline passed")
  await expect(homeCard(page).getByRole("button")).toHaveCount(2)
  await homeCard(page).getByText("Deadline passed").first().click({
    // The button's area covers the text, so the click lands on it.
    force: true,
  })

  await expect(page).toHaveURL("/goal")
  await expect(goalCard(page)).toContainText("Deadline passed")
})

test("without a goal Home's card isn't tappable, and its link opens the form, which returns Home", async ({
  page,
}) => {
  await mockGoalApi(page)
  await page.goto("/")

  const card = homeCard(page)

  await expect(card).toContainText("80.0")
  await expect(card.getByRole("button")).toHaveCount(0)
  await card.click({ position: { x: 8, y: 8 } })
  await expect(page).toHaveURL("/")

  await card.getByRole("link", { name: "Set a goal" }).click()
  await expect(page).toHaveURL("/goal/new")
  await page.getByLabel("Target weight").pressSequentially("720")
  await page.getByRole("button", { name: "Save" }).click()
  await expect(page).toHaveURL("/")
  await expect(card).toContainText("8.0 kg to go")
})

test("the previous goals say when they can't load, and load again", async ({
  page,
}) => {
  await mockGoalApi(page, ALL)
  await page.route("**/api/goals", (route) => route.fulfill({ status: 500 }))
  await page.goto("/goal")

  const retry = previousGoals(page).getByRole("button", { name: "Try again" })

  await expect(goalCard(page)).toBeVisible()
  await expect(retry).toBeVisible()
  await page.unroute("**/api/goals")
  await page.route("**/api/goals", (route) =>
    route.fulfill({
      body: JSON.stringify({ items: HISTORY }),
      contentType: "application/json",
    }),
  )
  await retry.click()
  await expect(rows(page)).toHaveCount(3)
})

const deleteButton = (page: Page) =>
  page.getByRole("button", { name: "Delete goal" })
const deleteDialog = (page: Page) =>
  page.getByRole("alertdialog", { name: "Delete goal?" })

test("deleting a past goal asks first, then takes it off the list and off Trends", async ({
  page,
}) => {
  const mock = await mockGoalApi(page, ALL)

  await page.goto("/trends")
  await page.getByRole("radio", { name: "All" }).click()

  const lines = page.getByTestId("trend-chart").getByTestId("goal-line")

  await expect(lines).toHaveCount(4)

  await page.goto("/goal")
  await rows(page).first().click()
  await deleteButton(page).click()
  await expect(deleteDialog(page)).toContainText(
    "The goal and its line on Trends go away, and this can't be undone. Your measurements stay.",
  )
  await deleteDialog(page).getByRole("button", { name: "Cancel" }).click()
  await expect(deleteDialog(page)).toHaveCount(0)
  await expect(page).toHaveURL("/goal/short")
  expect(mock.deletedIds).toEqual([])

  await deleteButton(page).click()
  await deleteDialog(page)
    .getByRole("button", { exact: true, name: "Delete" })
    .click()

  await expect(page).toHaveURL("/goal")
  await expect(
    page.locator("[data-slot=toast-region]").getByRole("status"),
  ).toHaveText("Goal deleted.")
  await expect(goalCard(page)).toBeVisible()
  await expect(rows(page)).toHaveCount(2)
  await expect(rows(page).first()).toContainText("Lose · 84.5 kg")
  expect(mock.deletedIds).toEqual(["short"])

  await page.getByRole("link", { name: "Trends" }).click()
  await page.getByRole("radio", { name: "All" }).click()
  await expect(lines).toHaveCount(3)
})

test("a past goal that fails to delete stays, with the error", async ({
  page,
}) => {
  await mockGoalApi(page, ALL)
  await page.route("**/api/goals/*", (route) => route.fulfill({ status: 500 }))
  await page.goto("/goal/short")
  await deleteButton(page).click()
  await deleteDialog(page)
    .getByRole("button", { exact: true, name: "Delete" })
    .click()

  await expect(page.getByRole("alert")).toContainText(
    "Could not delete the goal.",
  )
  await expect(deleteDialog(page)).toHaveCount(0)
  await expect(page).toHaveURL("/goal/short")
  await expect(result(page, "Weight")).toContainText("2.0 kg to go")

  await back(page).click()
  await expect(rows(page)).toHaveCount(3)
})

test.describe("offline", () => {
  test.use({ serviceWorkers: "allow" })

  test("the goals open from the device, with nothing to change them", async ({
    context,
    page,
  }) => {
    await mockGoalApi(page, ALL)
    // The cache is written at most once a second, so the clock has to run.
    await page.clock.setSystemTime(NOW)
    await page.goto("/goal")
    await expect(rows(page)).toHaveCount(3)
    await page.evaluate(() => navigator.serviceWorker.ready)
    await cacheStored(page)

    await context.setOffline(true)
    await page.route("**/api/**", (route) =>
      route.abort("internetdisconnected"),
    )
    await page.goto("/settings")
    await page.getByRole("button", { name: /^Goal/ }).click()
    await expect(page).toHaveURL("/goal")
    await expect(goalCard(page)).toContainText("7.0 kg to go")

    for (const name of ["Adjust", "New goal", "End goal"]) {
      await expect(page.getByRole("button", { name })).toBeDisabled()
    }

    await rows(page).first().click()
    await expect(result(page, "Weight")).toContainText("2.0 kg to go")
    await expect(chart(page)).toBeVisible()
    await expect(deleteButton(page)).toBeDisabled()
  })

  test("a form left open when the connection drops can't be saved", async ({
    context,
    page,
  }) => {
    await mockGoalApi(page, { initial: ACTIVE_GOAL })
    await page.goto("/goal/edit")
    await page.getByLabel("Target weight").press("End")
    await page.getByLabel("Target weight").press("Backspace")
    await page.getByLabel("Target weight").pressSequentially("5")
    await expect(page.getByRole("button", { name: "Save" })).toBeEnabled()

    await context.setOffline(true)

    await expect(page.getByRole("button", { name: "Save" })).toBeDisabled()
  })
})

for (const language of ["en", "pt-BR", "es"] as const) {
  for (const units of [
    { lengthUnit: "cm", weightUnit: "kg" },
    { lengthUnit: "in", weightUnit: "lb" },
  ] as const) {
    test(`nothing is cut off at 320px in ${language} with ${units.weightUnit}`, async ({
      page,
    }) => {
      await page.setViewportSize({ height: 800, width: 320 })
      await mockGoalApi(page, { ...ALL, user: { language, ...units } })

      for (const [path, ready] of [
        ["/", "[data-slot=overview-secondary]"],
        ["/goal", "[data-slot=previous-goal]"],
        ["/goal/short", "[data-slot=goal-result]"],
        ["/goal/empty", "[data-slot=goal-result]"],
      ]) {
        await page.goto(path)
        await expect(page.locator(ready).first()).toBeVisible()
        await expect(page.locator("[data-slot=skeleton]")).toHaveCount(0)
        await animationsEnd(page.locator("body"))

        // The layer that makes a whole card tappable is wider than its button.
        await page.addStyleTag({
          content:
            "[data-slot=card] button::after { content: none !important }",
        })

        // Text past its card, or wider than its own box, is cut or overlaps its neighbor.
        const cut = await page.locator("main").evaluate((main) =>
          [
            ...main.querySelectorAll<HTMLElement>(
              "[data-slot=card] *, h1, button",
            ),
          ]
            .filter(
              (element) =>
                !element.closest("svg, .sr-only") &&
                element.offsetWidth > 1 &&
                [...element.childNodes].some(
                  ({ nodeType }) => nodeType === Node.TEXT_NODE,
                ),
            )
            .filter((element) => {
              const card = element.closest("[data-slot=card]") ?? main
              const edge = card.getBoundingClientRect()
              const box = element.getBoundingClientRect()

              return (
                box.right > edge.right + 0.5 ||
                box.left < edge.left - 0.5 ||
                (element.scrollWidth > element.clientWidth + 1 &&
                  getComputedStyle(element).display !== "inline")
              )
            })
            .map((element) => element.textContent),
        )

        expect(cut, path).toEqual([])
        expect(
          await page.evaluate(
            () =>
              document.querySelector("main")!.scrollWidth -
              document.querySelector("main")!.clientWidth,
          ),
          path,
        ).toBe(0)
      }
    })
  }
}

test("a goal's days are counted with both ends", async ({ page }) => {
  await mockGoalApi(page, {
    history: [{ ...EMPTY, endDate: EMPTY.startDate }],
    points: [trendPoint(addDays(EMPTY.startDate, -1), 88)],
  })
  await page.goto("/goal/empty")

  await expect(page.locator("main")).toContainText("Duration1 day")
  await expect(result(page, "Weight")).toContainText("In range")
})

for (const [days, dates] of [
  [1, ["Jan 1"]],
  [2, ["Jan 1", "Jan 2"]],
  [3, ["Jan 1", "Jan 2", "Jan 3"]],
] as const) {
  test(`the chart of a ${days}-day goal names each day once`, async ({
    page,
  }) => {
    await mockGoalApi(page, {
      history: [{ ...EMPTY, endDate: addDays(EMPTY.startDate, days - 1) }],
      points: [trendPoint(EMPTY.startDate, 88)],
    })
    await page.goto("/goal/empty")

    await expect(
      chart(page).locator("text").filter({ hasText: /Jan/ }),
    ).toHaveText([...dates])
  })
}
