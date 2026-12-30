import type {
  Goal,
  GoalSaveInput,
  GoalMetricValues,
  GoalStartBound,
} from "../../contracts/goals"
import {
  expect,
  type Page,
  type Route,
  signedInSession,
  test,
} from "./fixtures"
import { expectHoverAnswer, expectNoHoverAnswer } from "./hover"
import { animationsEnd, letTimePass } from "./waits"

// Fixed with page.clock, so the deadline is a day of the next month
const NOW = new Date(2026, 5, 12, 12)
const DEADLINE = "2026-07-15"
const PAST_START = { bodyFatPercentage: 25, weightKg: 83 }

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({
    body: JSON.stringify(body),
    contentType: "application/json",
    status,
  })
}

/** A stateful `/api/goal` mock (not `/api/goals`, which the glob doesn't match), recording each PUT body. */
async function mockGoalApi(
  page: Page,
  options: {
    initial?: Goal | null
    minStart?: GoalStartBound | null
    putError?: { code: string; params?: Record<string, number | string> }
    startWeightKg?: number
  } = {},
) {
  let goal = options.initial ?? null
  const startReference: GoalMetricValues = {
    bodyFatPercentage: 22,
    musclePercentage: null,
    waistCm: 90,
    weightKg: options.startWeightKg ?? 80,
  }
  const puts: GoalSaveInput[] = []
  const referenceQueries: Array<string | null> = []
  let deletes = 0
  let heldReads: { matches: RegExp; released: Promise<void> } | null = null

  await page.clock.setFixedTime(NOW)

  await page.route("**/api/auth/session", (route) =>
    json(route, {
      user: { ...signedInSession.user, language: "en" },
    }),
  )
  await page.route("**/api/tokens", (route) => json(route, { items: [] }))
  // A regex, since the glob "**/api/goal" doesn't match a `?startDate=` query
  await page.route(/\/api\/goal(\?.*)?$/, async (route) => {
    const method = route.request().method()

    if (method === "PUT") {
      puts.push(route.request().postDataJSON() as GoalSaveInput)

      if (options.putError) {
        return json(
          route,
          {
            action: "Review the goal details and try again.",
            code: options.putError.code,
            message: "The goal breaks a rule.",
            name: "ValidationError",
            params: options.putError.params,
            statusCode: 400,
          },
          400,
        )
      }

      // `intent` is of the request, not of the goal the API answers
      const input: Partial<GoalSaveInput> = { ...puts[puts.length - 1] }

      delete input.intent

      goal = {
        deadline: null,
        id: "g1",
        startBodyFatPercentage: input.targetBodyFatPercentage ? 22 : null,
        startMusclePercentage: null,
        startWaistCm: input.targetWaistCm ? 90 : null,
        startWeightKg: 80,
        startDate: "2026-06-10",
        endDate: null,
        targetBodyFatPercentage: null,
        targetMusclePercentage: null,
        targetWaistCm: null,
        toleranceKg: null,
        weeklyRateKg: null,
        ...input,
      } as Goal

      return json(route, { goal })
    }

    if (method === "DELETE") {
      deletes += 1
      goal = null

      return json(route, { ok: true })
    }

    // A past start has its own reference, so the preview can tell the dates apart
    const startDate = new URL(route.request().url()).searchParams.get(
      "startDate",
    )

    referenceQueries.push(startDate)

    if (heldReads?.matches.test(route.request().url())) {
      await heldReads.released
    }

    return json(route, {
      goal,
      minStart: options.minStart ?? null,
      startReference: startDate
        ? { ...startReference, ...PAST_START }
        : startReference,
    })
  })

  return {
    deletes: () => deletes,
    /** Holds the reads whose address matches until the returned function is called. */
    holdReads: (matches: RegExp) => {
      let release = () => {}

      heldReads = {
        matches,
        released: new Promise((resolve) => (release = resolve)),
      }

      return () => release()
    },
    puts,
    referenceQueries,
    /** Changes the stored goal as another device would. */
    setGoal: (next: Goal | null) => {
      goal = next
    },
  }
}

const toast = (page: Page) =>
  page.locator('[data-slot="toast-region"]').getByRole("status")
const goalRow = (page: Page) => page.getByRole("button", { name: /^Goal/ })
const form = (page: Page) => page.locator("#goal-form")
const save = (page: Page) => page.getByRole("button", { name: "Save" })

async function openGoalPage(page: Page) {
  await page.goto("/settings")
  await goalRow(page).click()
  await expect(page).toHaveURL("/goal")
}

test("the date field shows its border under the mouse, under the focus one", async ({
  page,
}) => {
  await mockGoalApi(page)
  await openGoalPage(page)
  await form(page).getByRole("radio", { name: "Deadline", exact: true }).click()

  const date = page.getByRole("button", { name: /^Deadline date/ })

  await expectHoverAnswer(date)
  await date.focus()
  await page.keyboard.press("Shift+Tab")
  await page.keyboard.press("Tab")
  await expect(date).toBeFocused()
  await expectNoHoverAnswer(date)
})

test("defines a Lose goal with a deadline from the calendar and a secondary target", async ({
  page,
}) => {
  const mock = await mockGoalApi(page)

  await openGoalPage(page)
  await expect(
    page.getByRole("heading", { level: 1, name: "Set goal" }),
  ).toBeVisible()
  await expect(page.getByRole("group", { name: "Goal summary" })).toContainText(
    "80.0",
  )

  await form(page).getByLabel("Target weight").pressSequentially("720")
  await expect(page.getByRole("group", { name: "Goal summary" })).toContainText(
    "8.0 kg to target",
  )
  await form(page).getByRole("radio", { name: "Deadline", exact: true }).click()
  await page
    .getByRole("button", {
      name: "Deadline date, not chosen, open calendar",
    })
    .click()

  const calendar = page.getByRole("dialog", { name: "Choose a date" })

  await expect(
    calendar.getByRole("button", { name: /June 12(st|nd|rd|th), 2026/ }),
  ).toBeDisabled()
  await calendar.getByRole("button", { name: "Go to the next month" }).click()
  await calendar
    .getByRole("button", { name: /July 15(st|nd|rd|th), 2026/ })
    .click()
  await expect(calendar).toHaveCount(0)
  await expect(
    page.getByRole("button", {
      name: "Deadline date, 07/15/2026, open calendar",
    }),
  ).toBeVisible()

  await expect(form(page).getByText("current: 22.0")).toBeVisible()
  await form(page)
    .getByRole("textbox", { name: "Body fat" })
    .pressSequentially("150")
  await save(page).click()

  await expect(page).toHaveURL("/settings")
  await expect(toast(page)).toHaveText("Goal saved.")
  await expect(goalRow(page)).toContainText("Lose · 72.0 kg")
  expect(mock.puts).toEqual([
    {
      intent: "new",
      deadline: DEADLINE,
      targetBodyFatPercentage: 15,
      targetMusclePercentage: null,
      targetWaistCm: null,
      targetWeightKg: 72,
      startDate: "2026-06-12",
      toleranceKg: null,
      type: "lose",
      weeklyRateKg: null,
    },
  ])
})

test("editing opens the page prefilled and saves the new values", async ({
  page,
}) => {
  const mock = await mockGoalApi(page, {
    initial: {
      deadline: null,
      endDate: null,
      id: "g1",
      startBodyFatPercentage: null,
      startDate: "2026-06-01",
      startMusclePercentage: null,
      startWaistCm: null,
      startWeightKg: 80,
      targetBodyFatPercentage: null,
      targetMusclePercentage: null,
      targetWaistCm: 85,
      targetWeightKg: 72,
      toleranceKg: null,
      type: "lose",
      weeklyRateKg: 0.5,
    },
  })

  await openGoalPage(page)

  await expect(
    page.getByRole("heading", { level: 1, name: "Edit goal" }),
  ).toBeVisible()
  await expect(form(page).getByLabel("Target weight")).toHaveValue("72.0")
  await expect(form(page).getByLabel("Weekly pace")).toHaveValue("0.50")
  await expect(form(page).getByLabel("Waist")).toHaveValue("85.0")
  await expect(save(page)).toBeDisabled()

  await form(page).getByLabel("Target weight").press("End")
  await form(page).getByLabel("Target weight").press("Backspace")
  await form(page).getByLabel("Target weight").pressSequentially("5")
  await expect(save(page)).toBeEnabled()
  await save(page).click()

  await expect(page).toHaveURL("/settings")
  await expect(goalRow(page)).toContainText("Lose · 72.5 kg")
  expect(mock.puts).toHaveLength(1)
  expect(mock.puts[0]).toMatchObject({
    intent: "adjust",
    startDate: "2026-06-01",
    targetWaistCm: 85,
    targetWeightKg: 72.5,
    weeklyRateKg: 0.5,
  })
})

test("a goal can start on a past day, with its reference and the request carrying the date", async ({
  page,
}) => {
  const mock = await mockGoalApi(page, {
    minStart: { date: "2026-06-03", reason: "first_weight" },
  })

  await openGoalPage(page)

  const summary = page.getByRole("group", { name: "Goal summary" })
  const startButton = page.getByRole("button", {
    name: "Goal start, 06/12/2026, open calendar",
  })

  await expect(summary).toContainText("Current")
  await form(page).getByLabel("Target weight").pressSequentially("720")
  await startButton.click()

  const calendar = page.getByRole("dialog", { name: "Choose a date" })

  await expect(
    calendar.getByRole("button", { name: /June 2(st|nd|rd|th), 2026/ }),
  ).toBeDisabled()
  await expect(
    calendar.getByRole("button", { name: /June 13(st|nd|rd|th), 2026/ }),
  ).toBeDisabled()
  await calendar
    .getByRole("button", { name: /June 5(st|nd|rd|th), 2026/ })
    .click()

  await expect(
    page.getByRole("button", {
      name: "Goal start, 06/05/2026, open calendar",
    }),
  ).toBeVisible()
  await expect(summary).toContainText("On 06/05")
  await expect(summary).toContainText("83.0")
  await expect(summary).toContainText("11.0 kg to target")
  expect(mock.referenceQueries).toContain("2026-06-05")
  await expect(form(page).getByText("current: 22.0")).toBeVisible()

  await save(page).click()
  await expect(page).toHaveURL("/settings")
  expect(mock.puts).toHaveLength(1)
  expect(mock.puts[0]).toMatchObject({
    startDate: "2026-06-05",
    targetWeightKg: 72,
  })
})

test("changing only the start date of an edited goal makes it savable", async ({
  page,
}) => {
  const mock = await mockGoalApi(page, {
    initial: {
      deadline: null,
      endDate: null,
      id: "g1",
      startBodyFatPercentage: null,
      startDate: "2026-06-01",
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
    },
  })

  await openGoalPage(page)
  await expect(
    page.getByRole("button", {
      name: "Goal start, 06/01/2026, open calendar",
    }),
  ).toBeVisible()
  await expect(save(page)).toBeDisabled()

  await page
    .getByRole("button", {
      name: "Goal start, 06/01/2026, open calendar",
    })
    .click()
  await page
    .getByRole("dialog", { name: "Choose a date" })
    .getByRole("button", { name: /June 12(st|nd|rd|th), 2026/ })
    .click()
  await expect(save(page)).toBeEnabled()
  await save(page).click()

  await expect(page).toHaveURL("/settings")
  expect(mock.puts[0]).toMatchObject({ startDate: "2026-06-12" })
})

test("only the None pace explains itself, and choosing another keeps the control in place", async ({
  page,
}) => {
  await mockGoalApi(page)
  await page.goto("/goal")

  const hint = form(page).getByText(
    "Only tracks the distance to the target weight.",
  )
  const pace = form(page).getByRole("radiogroup", {
    name: "Deadline or pace",
  })

  await expect(hint).toBeVisible()
  const before = await pace.boundingBox()

  await pace.getByRole("radio", { name: "Pace" }).click()
  await expect(hint).toHaveCount(0)
  expect((await pace.boundingBox())!.y).toBe(before!.y)
})

test("Maintain asks for a tolerance and hides the pace", async ({ page }) => {
  const mock = await mockGoalApi(page)

  await openGoalPage(page)

  await expect(form(page).getByRole("radio", { name: "None" })).toBeVisible()
  await form(page).getByRole("radio", { name: "Maintain" }).click()
  await expect(form(page).getByRole("radio", { name: "None" })).toBeHidden()
  await expect(form(page).getByLabel("Tolerance")).toBeVisible()
  await expect(form(page).getByLabel("Target weight")).toHaveValue("80.0")

  await save(page).click()

  await expect(
    form(page).getByText("Enter a tolerance greater than zero."),
  ).toBeVisible()
  await expect(form(page).getByLabel("Tolerance")).toBeFocused()
  expect(mock.puts).toEqual([])

  await form(page).getByLabel("Tolerance").pressSequentially("10")
  await expect(
    form(page).getByText("For each side of the target."),
  ).toBeVisible()
  await expect(page.getByRole("group", { name: "Goal summary" })).toContainText(
    "Range of 79.0 to 81.0 kg",
  )

  const weight = form(page).getByLabel("Target weight")

  await weight.press("End")
  for (let digit = 0; digit < 3; digit += 1) {
    await weight.press("Backspace")
  }
  await weight.pressSequentially("750")
  await expect(
    form(page).getByText("Current: 80 kg, outside the range. Use Lose."),
  ).toBeVisible()

  await save(page).click()

  await expect(page).toHaveURL("/settings")
  await expect(goalRow(page)).toContainText("Maintain · 75.0 kg")
  expect(mock.puts[0]).toMatchObject({
    deadline: null,
    toleranceKg: 1,
    type: "maintain",
    weeklyRateKg: null,
  })
})

test("Maintain compares its range with today's weight when the goal started earlier", async ({
  page,
}) => {
  await mockGoalApi(page, {
    initial: {
      ...ACTIVE_GOAL,
      startWeightKg: 83,
      targetWeightKg: 75,
      toleranceKg: 1,
      type: "maintain",
    },
  })
  await page.goto("/goal")

  await expect(page.getByRole("group", { name: "Goal summary" })).toContainText(
    "83.0",
  )
  await expect(
    form(page).getByText("Current: 80 kg, outside the range. Use Lose."),
  ).toBeVisible()
})

test("choosing Maintain fills in today's weight when the goal started earlier", async ({
  page,
}) => {
  await mockGoalApi(page, { initial: { ...ACTIVE_GOAL, startWeightKg: 83 } })
  await page.goto("/goal")
  // The start date's weight is in, so it could be the one filled in.
  await expect(page.getByRole("group", { name: "Goal summary" })).toContainText(
    "83.0",
  )

  await form(page).getByRole("radio", { name: "Maintain" }).click()
  await expect(form(page).getByLabel("Target weight")).toHaveValue("80.0")
  await form(page).getByLabel("Tolerance").pressSequentially("10")
  await expect(form(page).getByText("outside the range")).toHaveCount(0)
})

test("a chosen deadline left empty is flagged on its row", async ({ page }) => {
  const mock = await mockGoalApi(page)

  await openGoalPage(page)
  await form(page).getByLabel("Target weight").pressSequentially("720")
  await form(page).getByRole("radio", { name: "Deadline", exact: true }).click()
  await save(page).click()

  const deadline = page.getByRole("button", { name: /^Deadline date/ })

  await expect(deadline).toHaveAccessibleDescription(
    "Choose the deadline date.",
  )
  await expect(deadline).toBeFocused()
  expect(mock.puts).toEqual([])
})

test("a target on the wrong side of the current weight is flagged in the field without sending", async ({
  page,
}) => {
  const mock = await mockGoalApi(page)

  await openGoalPage(page)
  await form(page).getByRole("radio", { name: "Gain" }).click()
  await form(page).getByLabel("Target weight").pressSequentially("700")
  await save(page).click()

  await expect(form(page).getByLabel("Target weight")).toHaveAttribute(
    "aria-invalid",
    "true",
  )
  await expect(
    form(page).getByLabel("Target weight"),
  ).toHaveAccessibleDescription(
    /To gain weight, the target must be above the current weight \(80 kg\)\./,
  )
  expect(mock.puts).toEqual([])
})

test("an API error shows as a toast and keeps the page open", async ({
  page,
}) => {
  // The mock's start weight lets the form pass, so only the API rejects it
  const mock = await mockGoalApi(page, {
    putError: {
      code: "GOAL_LOSE_TARGET_NOT_BELOW_CURRENT",
      params: { current: 80 },
    },
    startWeightKg: 90,
  })

  await openGoalPage(page)
  await save(page).click()
  await expect(form(page).getByText("Enter the target weight.")).toBeVisible()
  expect(mock.puts).toEqual([])

  await form(page).getByLabel("Target weight").pressSequentially("850")
  await save(page).click()

  await expect(page.locator('[data-slot="toast-region"]')).toContainText(
    "the target must be below the current weight",
  )
  await expect(page).toHaveURL("/goal")
  expect(mock.puts).toHaveLength(1)
})

test("Cancel asks before discarding typed values and returns to Settings", async ({
  page,
}) => {
  await mockGoalApi(page)

  await openGoalPage(page)
  await page.getByRole("button", { name: "Cancel" }).click()
  await expect(page).toHaveURL("/settings")

  await goalRow(page).click()
  await form(page).getByLabel("Target weight").pressSequentially("720")
  await page.getByRole("button", { name: "Cancel" }).click()

  const dialog = page.getByRole("alertdialog", {
    name: "Discard changes?",
  })

  await dialog.getByRole("button", { name: "Keep editing" }).click()
  await expect(page).toHaveURL("/goal")
  await expect(form(page).getByLabel("Target weight")).toHaveValue("72.0")

  await page.getByRole("button", { name: "Cancel" }).click()
  await dialog.getByRole("button", { name: "Discard" }).click()
  await expect(page).toHaveURL("/settings")
})

test("going back in browser history asks before discarding typed values", async ({
  page,
}) => {
  await mockGoalApi(page)
  await page.goto("/settings/fields")
  // The link pushes, so the field screen stays behind the goal page.
  await page.getByRole("link", { name: "Back" }).click()
  await goalRow(page).click()
  await form(page).getByLabel("Target weight").pressSequentially("720")

  const dialog = page.getByRole("alertdialog", { name: "Discard changes?" })

  await page.evaluate(() => history.back())
  await dialog.getByRole("button", { name: "Keep editing" }).click()
  await expect(page).toHaveURL("/goal")
  await expect(form(page).getByLabel("Target weight")).toHaveValue("72.0")

  await page.evaluate(() => history.back())
  await dialog.getByRole("button", { name: "Discard" }).click()
  await expect(page).toHaveURL("/settings/fields")
})

test("going back while a save runs asks first, and a refused save still says so", async ({
  page,
}) => {
  await mockGoalApi(page)
  await page.route("**/api/goal", async (route) => {
    if (route.request().method() !== "PUT") {
      return route.fallback()
    }

    await new Promise((resolve) => setTimeout(resolve, 1000))

    return route.fulfill({ status: 503 })
  })
  await page.goto("/settings/fields")
  await page.getByRole("link", { name: "Back" }).click()
  await goalRow(page).click()
  await form(page).getByLabel("Target weight").pressSequentially("720")
  await save(page).click()
  await page.evaluate(() => history.back())
  await page
    .getByRole("alertdialog", { name: "Discard changes?" })
    .getByRole("button", { name: "Discard" })
    .click()
  await expect(page).toHaveURL("/settings/fields")

  await expect(page.getByRole("alert")).toBeVisible()
})

const ACTIVE_GOAL: Goal = {
  deadline: null,
  endDate: null,
  id: "g1",
  startBodyFatPercentage: null,
  startDate: "2026-06-01",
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

test("ending the goal that fails after the user left still says so", async ({
  page,
}) => {
  await mockGoalApi(page, { initial: ACTIVE_GOAL })
  await page.route("**/api/goal", async (route) => {
    if (route.request().method() !== "DELETE") {
      return route.fallback()
    }

    await new Promise((resolve) => setTimeout(resolve, 1000))

    return route.fulfill({ status: 503 })
  })
  await page.goto("/settings/fields")
  await page.getByRole("link", { name: "Back" }).click()
  await goalRow(page).click()
  await page.getByRole("button", { name: "End goal" }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "End" })
    .click()
  await page.evaluate(() => history.back())
  await expect(page).toHaveURL("/settings/fields")
  await expect(page.getByRole("alert")).toHaveCount(0)

  await expect(page.getByRole("alert")).toBeVisible()
})

test("ending the goal asks for confirmation and returns to Settings", async ({
  page,
}) => {
  const mock = await mockGoalApi(page, {
    initial: ACTIVE_GOAL,
  })

  await openGoalPage(page)
  await page.getByRole("button", { name: "End goal" }).click()

  const dialog = page.getByRole("alertdialog", { name: "End goal?" })

  await dialog.getByRole("button", { name: "Cancel" }).click()
  expect(mock.deletes()).toBe(0)
  await expect(page).toHaveURL("/goal")

  await page.getByRole("button", { name: "End goal" }).click()
  await dialog.getByRole("button", { name: "End" }).click()

  await expect(page).toHaveURL("/settings")
  await expect(toast(page)).toHaveText("Goal ended.")
  await expect(goalRow(page)).toHaveText("GoalSet")
  expect(mock.deletes()).toBe(1)
})

test("ending the goal with unsaved changes leaves without asking to discard", async ({
  page,
}) => {
  await mockGoalApi(page, { initial: ACTIVE_GOAL })
  await openGoalPage(page)
  await form(page).getByLabel("Target weight").pressSequentially("710")
  await page.getByRole("button", { name: "End goal" }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "End" })
    .click()

  await expect(page).toHaveURL("/settings")
  await expect(page.getByRole("alertdialog")).toHaveCount(0)
})

test("a goal that fails to end stays on its page and shows the error", async ({
  page,
}) => {
  await mockGoalApi(page, { initial: ACTIVE_GOAL })
  await page.route("**/api/goal", (route) =>
    route.request().method() === "DELETE"
      ? route.fulfill({ status: 500 })
      : route.fallback(),
  )
  await openGoalPage(page)
  await page.getByRole("button", { name: "End goal" }).click()
  await page
    .getByRole("alertdialog", { name: "End goal?" })
    .getByRole("button", { name: "End" })
    .click()

  await expect(page.getByRole("alert")).toBeVisible()
  await expect(page.getByRole("alertdialog")).toBeHidden()
  await expect(page).toHaveURL("/goal")
})

test("a new goal has nothing to end", async ({ page }) => {
  await mockGoalApi(page)
  await openGoalPage(page)

  await expect(save(page)).toBeVisible()
  await expect(page.getByRole("button", { name: "End goal" })).toHaveCount(0)
})

test.describe("when a new deploy takes over", () => {
  test.use({ serviceWorkers: "allow" })

  /** Opens a new goal with a typed weight, on a page the worker already controls, as after any earlier visit. */
  async function startGoalEdit(page: Page) {
    await mockGoalApi(page)
    await page.goto("/settings")
    await page.evaluate(() => navigator.serviceWorker.ready)
    await page.reload()
    await goalRow(page).click()
    await form(page).getByLabel("Target weight").pressSequentially("720")
  }

  /** Swaps in a worker under a new URL, as a deploy does, and marks the document so a reload shows. */
  async function deploy(page: Page) {
    await page.evaluate(async () => {
      document.documentElement.dataset.beforeDeploy = ""
      const takenOver = new Promise((resolve) =>
        navigator.serviceWorker.addEventListener("controllerchange", resolve, {
          once: true,
        }),
      )

      await navigator.serviceWorker.register("/service-worker.js?deploy=2")
      await takenOver
    })
  }

  const oldDocument = (page: Page) => page.locator("html[data-before-deploy]")

  const endings = {
    discarded: async (page: Page) => {
      await page.getByRole("button", { name: "Cancel" }).click()
      await page.getByRole("button", { name: "Discard" }).click()
    },
    saved: (page: Page) => save(page).click(),
  }

  for (const [ending, endEdit] of Object.entries(endings)) {
    test(`the app reloads only after the goal edits are ${ending}`, async ({
      page,
    }) => {
      await startGoalEdit(page)
      await deploy(page)

      // A reload takes a moment to show, so give a wrong one the time to happen.
      await letTimePass(page, 1000)
      await expect(oldDocument(page)).toHaveCount(1)
      await expect(form(page).getByLabel("Target weight")).toHaveValue("72.0")

      await endEdit(page)

      await expect(oldDocument(page)).toHaveCount(0)
      await expect(page).toHaveURL("/settings")
    })
  }
})

test("each goal type has an icon above its name, and every name fits at 320px", async ({
  page,
}) => {
  await page.setViewportSize({ height: 800, width: 320 })
  await mockGoalApi(page)
  await page.goto("/goal")

  const types = page
    .getByRole("radiogroup", { name: "Objective" })
    .getByRole("radio")

  await expect(types).toHaveText(["Lose", "Gain", "Maintain"])

  for (const type of await types.all()) {
    await expect(type.locator("svg")).toBeVisible()
    expect(
      await type.evaluate(
        (element) => element.scrollWidth - element.clientWidth,
      ),
    ).toBeLessThanOrEqual(0)
  }
})

/** Opens the new goal's form through the link of the current one. */
async function openNewGoalPage(page: Page) {
  await openGoalPage(page)
  await page.getByRole("link", { name: "Start a new goal" }).click()
  await expect(
    page.getByRole("heading", { level: 1, name: "New goal" }),
  ).toBeVisible()
}

const confirmation = (page: Page) =>
  page.getByRole("alertdialog", { name: "End your current goal?" })

test("the new goal's form opens empty, starting today and after the current goal", async ({
  page,
}) => {
  await mockGoalApi(page, { initial: ACTIVE_GOAL })
  await openNewGoalPage(page)

  await expect(page).toHaveURL("/goal/new")
  await expect(form(page).getByLabel("Target weight")).toHaveValue("")
  await expect(
    form(page).getByText("Your current goal will end and stay in the history."),
  ).toBeVisible()
  await expect(page.getByRole("button", { name: "End goal" })).toHaveCount(0)

  await page
    .getByRole("button", { name: "Goal start, 06/12/2026, open calendar" })
    .click()

  const calendar = page.getByRole("dialog", { name: "Choose a date" })

  await expect(
    calendar.getByRole("button", { name: /June 1(st|nd|rd|th), 2026/ }),
  ).toBeDisabled()
  await expect(
    calendar.getByRole("button", { name: /June 2(st|nd|rd|th), 2026/ }),
  ).toBeEnabled()
})

test("saving a new goal asks first, and cancelling keeps what was typed", async ({
  page,
}) => {
  const mock = await mockGoalApi(page, { initial: ACTIVE_GOAL })

  await openNewGoalPage(page)
  await form(page).getByLabel("Target weight").pressSequentially("700")
  await form(page)
    .getByRole("textbox", { name: "Waist" })
    .pressSequentially("850")

  const expectFormKept = async () => {
    await expect(confirmation(page)).toHaveCount(0)
    await expect(page).toHaveURL("/goal/new")
    await expect(form(page).getByLabel("Target weight")).toHaveValue("70.0")
    await expect(
      form(page).getByRole("textbox", { name: "Waist" }),
    ).toHaveValue("85.0")
    expect(mock.puts).toEqual([])
  }

  await save(page).click()
  await expect(confirmation(page)).toHaveAccessibleDescription(
    "Lose · 72.0 kg goes to the history and can't be reopened.",
  )
  await confirmation(page).getByRole("button", { name: "Cancel" }).click()
  await expectFormKept()

  await save(page).click()
  await expect(confirmation(page)).toBeVisible()
  await page.keyboard.press("Escape")
  await expectFormKept()

  await save(page).click()
  await confirmation(page).getByRole("button", { name: "End and save" }).click()

  await expect(page).toHaveURL("/settings")
  await expect(toast(page)).toHaveText("Goal saved.")
  await expect(goalRow(page)).toContainText("Lose · 70.0 kg")
  expect(mock.puts).toHaveLength(1)
  expect(mock.puts[0]).toMatchObject({
    intent: "new",
    startDate: "2026-06-12",
    targetWaistCm: 85,
    targetWeightKg: 70,
  })
})

test("a goal started today is said to be replaced", async ({ page }) => {
  await mockGoalApi(page, {
    initial: { ...ACTIVE_GOAL, startDate: "2026-06-12" },
  })
  await openNewGoalPage(page)

  await expect(
    form(page).getByText(
      "Your current goal started today, so it will be replaced and won't stay in the history.",
    ),
  ).toBeVisible()
  await form(page).getByLabel("Target weight").pressSequentially("700")
  await save(page).click()
  await expect(confirmation(page)).toHaveAccessibleDescription(
    "Lose · 72.0 kg will be replaced and won't stay in the history.",
  )
})

test("a refused new goal closes the dialog and keeps the form", async ({
  page,
}) => {
  await mockGoalApi(page, {
    initial: ACTIVE_GOAL,
    putError: {
      code: "GOAL_START_NOT_AFTER_ACTIVE_GOAL",
      params: { date: "2026-06-12" },
    },
  })
  await openNewGoalPage(page)
  await form(page).getByLabel("Target weight").pressSequentially("700")
  await save(page).click()
  await confirmation(page).getByRole("button", { name: "End and save" }).click()

  await expect(page.getByRole("alert")).toContainText(
    "a new one can start on 06/12/2026 at the earliest",
  )
  await expect(confirmation(page)).toHaveCount(0)
  await expect(page).toHaveURL("/goal/new")
  await expect(form(page).getByLabel("Target weight")).toHaveValue("70.0")
})

test("without an active goal the new goal's address sets the first one, with no dialog", async ({
  page,
}) => {
  const mock = await mockGoalApi(page)

  await page.goto("/goal/new")
  await expect(
    page.getByRole("heading", { level: 1, name: "Set goal" }),
  ).toBeVisible()
  await expect(form(page).getByText("Your current goal")).toHaveCount(0)
  await form(page).getByLabel("Target weight").pressSequentially("720")
  await save(page).click()

  await expect(page).toHaveURL("/settings")
  expect(mock.puts).toHaveLength(1)
  expect(mock.puts[0].intent).toBe("new")
})

test("moving to a new goal asks before discarding edits, and Cancel returns to Settings", async ({
  page,
}) => {
  await mockGoalApi(page, { initial: ACTIVE_GOAL })
  await openGoalPage(page)
  await form(page).getByLabel("Target weight").pressSequentially("710")
  await page.getByRole("link", { name: "Start a new goal" }).click()

  const discard = page.getByRole("alertdialog", { name: "Discard changes?" })

  await discard.getByRole("button", { name: "Discard" }).click()
  await expect(
    page.getByRole("heading", { level: 1, name: "New goal" }),
  ).toBeVisible()
  await expect(form(page).getByLabel("Target weight")).toHaveValue("")

  await page.getByRole("button", { name: "Cancel" }).click()
  await expect(page).toHaveURL("/settings")
})

test("the new goal's form opens at its top from the end of the current one", async ({
  page,
}) => {
  await mockGoalApi(page, { initial: ACTIVE_GOAL })
  await openGoalPage(page)

  const link = page.getByRole("link", { name: "Start a new goal" })

  await expect(link).toBeVisible()
  await animationsEnd(page.locator("main"))
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  await link.click()
  await expect(
    page.getByRole("heading", { level: 1, name: "New goal" }),
  ).toBeVisible()

  expect(await page.evaluate(() => window.scrollY)).toBe(0)
})

test("a goal ended on another device while its form is open is set again as a new one", async ({
  page,
}) => {
  const mock = await mockGoalApi(page, { initial: ACTIVE_GOAL })

  await page.goto("/settings")
  await expect(goalRow(page)).toContainText("72.0 kg")
  mock.setGoal(null)

  const release = mock.holdReads(/goal$/)

  await goalRow(page).click()
  await expect(
    page.getByRole("heading", { level: 1, name: "Edit goal" }),
  ).toBeVisible()
  release()
  await expect(
    page.getByRole("heading", { level: 1, name: "Set goal" }),
  ).toBeVisible()
  await save(page).click()

  await expect(page).toHaveURL("/settings")
  expect(mock.puts).toHaveLength(1)
  expect(mock.puts[0]).toMatchObject({ intent: "new", targetWeightKg: 72 })
})

test("a goal set on another device while the first one is typed isn't overwritten without asking", async ({
  page,
}) => {
  const mock = await mockGoalApi(page)

  await page.goto("/settings")
  await expect(goalRow(page)).toBeVisible()
  mock.setGoal(ACTIVE_GOAL)

  const release = mock.holdReads(/goal$/)

  await goalRow(page).click()
  await expect(
    page.getByRole("heading", { level: 1, name: "Set goal" }),
  ).toBeVisible()
  await form(page).getByLabel("Target weight").pressSequentially("700")
  release()
  await expect(
    page.getByRole("heading", { level: 1, name: "New goal" }),
  ).toBeVisible()
  await save(page).click()

  await expect(confirmation(page)).toBeVisible()
  expect(mock.puts).toEqual([])
  await confirmation(page).getByRole("button", { name: "End and save" }).click()
  await expect(page).toHaveURL("/settings")
  expect(mock.puts[0].intent).toBe("new")
})

test("the dialog keeps naming the ended goal while the save finishes", async ({
  page,
}) => {
  const mock = await mockGoalApi(page, { initial: ACTIVE_GOAL })

  await openNewGoalPage(page)
  await form(page).getByLabel("Target weight").pressSequentially("700")
  await page
    .getByRole("button", { name: "Goal start, 06/12/2026, open calendar" })
    .click()
  await page
    .getByRole("dialog", { name: "Choose a date" })
    .getByRole("button", { name: /June 5th, 2026/ })
    .click()
  await expect(
    page.getByRole("button", { name: /^Goal start, 06\/05\/2026/ }),
  ).toBeVisible()
  await save(page).click()
  await expect(confirmation(page)).toBeVisible()

  // The save waits for this read, while the saved goal already arrived in the other one
  const release = mock.holdReads(/startDate=/)
  const refreshed = page.waitForResponse(
    (response) =>
      /\/api\/goal$/.test(response.url()) &&
      response.request().method() === "GET",
  )

  await confirmation(page).getByRole("button", { name: "End and save" }).click()
  await refreshed
  await letTimePass(page, 300)
  await expect(confirmation(page)).toHaveAccessibleDescription(
    "Lose · 72.0 kg goes to the history and can't be reopened.",
  )

  release()
  await expect(page).toHaveURL("/settings")
})

test("leaving the form works where scrolling returns a promise", async ({
  page,
}) => {
  // Newer Chrome than Playwright's: an effect returning it would hand React a promise as its cleanup
  await page.addInitScript(() => {
    const scrollTo = window.scrollTo.bind(window) as (
      ...args: unknown[]
    ) => void

    Object.assign(window, {
      scrollTo: (...args: unknown[]) => {
        scrollTo(...args)

        return Promise.resolve()
      },
    })
  })
  await mockGoalApi(page, { initial: ACTIVE_GOAL })
  await openNewGoalPage(page)
  await page.getByRole("button", { name: "Cancel" }).click()

  await expect(goalRow(page)).toBeVisible()
})
