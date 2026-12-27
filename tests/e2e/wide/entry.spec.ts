import { normalizeMeasurementFields } from "../../../domain/measurement-fields"
import type {
  Language,
  OptionalMeasurementField,
} from "../../../contracts/auth"
import type { Measurement } from "../../../contracts/measurements"
import {
  expect,
  type Locator,
  lookupOf,
  type Page,
  recordNotFound,
  type Route,
  signedInEnglishSession,
  test,
} from "../fixtures"
import { expectEntryLoaded, openEntry } from "../open-entry"

// Headless Chromium hides the scrollbar a desktop draws, which takes width from the page.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } })

const NARROW = { height: 720, width: 1023 }
const WIDE = { height: 720, width: 1024 }
const WIDER = { height: 900, width: 1440 }

const TODAY = "2026-11-13"
const STORED_DATE = "2026-11-10"
const EMPTY_DATE = "2026-11-12"

const ALL_FIELDS = normalizeMeasurementFields([
  "bodyFatPercentage",
  "musclePercentage",
  "restingMetabolismKcal",
  "waistCm",
  "sleepHours",
  "disposition",
  "energy",
  "alcohol",
  "jointPain",
  "offProtocol",
  "sick",
  "notes",
])

function record(date: string): Measurement {
  return {
    alcohol: 1,
    bodyFatPercentage: 20.1,
    createdAt: `${date}T12:00:00.000Z`,
    date,
    disposition: 4,
    energy: 3,
    id: `measurement-${date}`,
    jointPain: {},
    musclePercentage: 41,
    notes: "Leg day",
    offProtocol: null,
    restingMetabolismKcal: 1712,
    sick: null,
    sleepHours: 7.5,
    updatedAt: `${date}T12:00:00.000Z`,
    waistCm: 85.3,
    weightKg: 76.1,
  }
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({
    body: JSON.stringify(body),
    contentType: "application/json",
    status,
  })

type Mocks = {
  fields?: OptionalMeasurementField[]
  jointPain?: Measurement["jointPain"]
  language?: Language
}

type ApiState = { deletedIds: string[]; puts: string[] }

/** One stored record, on `STORED_DATE`; every other date is empty. */
async function mockApi(
  page: Page,
  { fields = ALL_FIELDS, jointPain = {}, language = "en" }: Mocks = {},
): Promise<ApiState> {
  const state: ApiState = { deletedIds: [], puts: [] }
  const stored = {
    ...record(STORED_DATE),
    jointPain,
    derived: { bmi: 23.5, bodyFatKg: 15.3, muscleKg: 31.2 },
  }

  await page.clock.setFixedTime(new Date(2026, 10, 13, 12))
  await page.route("**/api/auth/session", (route) =>
    json(route, {
      user: {
        ...signedInEnglishSession.user,
        language,
        measurementFields: fields,
      },
    }),
  )
  await page.route("**/api/measurements?*", (route) =>
    json(route, { items: [stored] }),
  )
  await page.route("**/api/measurements/by-date/*", (route) => {
    const date = new URL(route.request().url()).pathname.split("/").pop() ?? ""

    if (route.request().method() === "PUT") {
      state.puts.push(date)

      return json(route, { item: record(date) })
    }

    return date === STORED_DATE
      ? json(route, lookupOf(stored))
      : json(route, recordNotFound, 404)
  })
  await page.route("**/api/measurements/measurement-*", (route) => {
    state.deletedIds.push(
      new URL(route.request().url()).pathname.split("/").pop() ?? "",
    )

    return json(route, { ok: true })
  })

  return state
}

const sidebar = (page: Page) => page.locator('[data-slot="sidebar"]')
const header = (page: Page) => page.getByRole("banner")
const sectionTitle = (page: Page, name: string) =>
  page.getByRole("heading", { exact: true, level: 2, name })

async function box(locator: Locator) {
  const bounds = await locator.boundingBox()

  if (!bounds) {
    throw new Error("The element is not rendered")
  }

  return bounds
}

const LEFT_TITLES = ["Scale", "Calculated", "Measurements", "Context"]
const RIGHT_TITLES = ["How you are", "Notes"]

/** The section titles of each column, as the page draws them. */
async function columnsOf(page: Page) {
  const titles = page.getByRole("heading", { level: 2 })
  const boxes = await Promise.all(
    (await titles.all()).map(async (title) => ({
      name: await title.innerText(),
      ...(await box(title)),
    })),
  )
  const starts = [...new Set(boxes.map(({ x }) => x))].sort((a, b) => a - b)

  return starts.map((start) =>
    boxes.filter(({ x }) => x === start).map(({ name }) => name),
  )
}

test("Entry has the sidebar and two columns from 1024px", async ({ page }) => {
  await mockApi(page)
  await page.setViewportSize(NARROW)
  await openEntry(page, STORED_DATE)
  await expect(sidebar(page)).toHaveCount(0)
  expect(await columnsOf(page)).toEqual([
    ["Scale", "Calculated", "Measurements", "How you are", "Context", "Notes"],
  ])

  for (const size of [WIDE, WIDER]) {
    await page.setViewportSize(size)
    await expect(sidebar(page)).toBeVisible()
    expect(await columnsOf(page)).toEqual([LEFT_TITLES, RIGHT_TITLES])

    const left = await box(sectionTitle(page, "Scale"))
    const right = await box(sectionTitle(page, "How you are"))
    const remove = await box(
      page.getByRole("button", { name: "Delete measurement" }),
    )
    const context = await box(sectionTitle(page, "Context"))

    expect(right.y).toBe(left.y)
    expect(right.width).toBeCloseTo(left.width, 0)
    expect(Math.abs(remove.x - left.x)).toBeLessThan(8)
    expect(remove.y).toBeGreaterThan(context.y)
  }
})

const weightField = (page: Page) =>
  page.getByRole("textbox", { name: "Weight" })

/** Replaces a filled masked field, which ignores `fill`, one Backspace per digit. */
async function retype(field: Locator, digits: string) {
  await field.click()
  // A click leaves the caret where it lands, and Backspace deletes from there.
  await field.press("End")

  const filled = (await field.inputValue()).replace(/\D/g, "")

  for (let count = filled.length; count > 0; count -= 1) {
    await field.press("Backspace")
  }

  await expect(field).toHaveValue("")
  await field.pressSequentially(digits)
}

test("one header row holds the date and the actions, and stays in view", async ({
  page,
}) => {
  await mockApi(page)
  await openEntry(page, STORED_DATE)

  await expect(page.getByRole("contentinfo")).toHaveCount(0)
  await expect(
    header(page).getByRole("heading", { level: 1, name: /Tue, Nov 10/ }),
  ).toBeVisible()

  const controls = [
    header(page).getByRole("button", { name: "Previous day" }),
    header(page).getByRole("button", { name: "Next day" }),
    header(page).getByRole("button", { name: /^Measurement date/ }),
    header(page).getByText("Editing", { exact: true }),
    header(page).getByRole("button", { name: "Cancel" }),
    header(page).getByRole("button", { name: "Update" }),
  ]
  const boxes = await Promise.all(controls.map(box))

  for (const [index, current] of boxes.entries()) {
    const previous = boxes[index - 1]

    if (previous) {
      expect(current.x).toBeGreaterThanOrEqual(previous.x + previous.width)
      expect(
        Math.abs(
          current.y + current.height / 2 - (previous.y + previous.height / 2),
        ),
      ).toBeLessThan(2)
    }
  }

  const resting = await box(header(page))

  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(0)
  expect(await box(header(page))).toEqual(resting)
})

test("Enter in a number field saves", async ({ page }) => {
  const state = await mockApi(page)

  await openEntry(page, EMPTY_DATE)
  await weightField(page).pressSequentially("731")
  await weightField(page).press("Enter")

  await expect.poll(() => state.puts).toEqual([EMPTY_DATE])
})

test("a scale's previous value sits at the right end of its label's line", async ({
  page,
}) => {
  await mockApi(page)
  await openEntry(page, EMPTY_DATE)

  for (const name of ["Mood", "Energy", "Alcohol"]) {
    const field = page
      .locator('[data-slot="field-row"]')
      .filter({ has: page.getByRole("radiogroup", { name }) })
    const label = await box(field.locator('[data-slot="field-label"]'))
    const hint = await box(field.getByText(/^previous:/))
    const scale = await box(field.getByRole("radiogroup"))

    expect(
      Math.abs(hint.y + hint.height / 2 - (label.y + label.height / 2)),
    ).toBeLessThan(4)
    expect(scale.x + scale.width - (hint.x + hint.width)).toBeLessThan(2)
  }
})

test("a new record with every field on fits a 1440 × 900 window", async ({
  page,
}) => {
  await page.setViewportSize(WIDER)
  await mockApi(page)
  await openEntry(page, EMPTY_DATE)
  await expect(
    page.getByRole("textbox", { name: "Weight" }),
  ).toHaveAccessibleDescription(/previous/)

  expect(
    await page.evaluate(
      () => document.documentElement.scrollHeight - window.innerHeight,
    ),
  ).toBeLessThanOrEqual(0)
})

const todayLink = (page: Page) =>
  sidebar(page).getByRole("link", { name: "Log today" })

async function openFromSidebar(page: Page) {
  await todayLink(page).click()
  await expectEntryLoaded(page)
}

test("the sidebar marks today's Entry as the current screen, and clicking it scrolls to the top", async ({
  page,
}) => {
  await mockApi(page)
  await openEntry(page, TODAY)
  await expect(todayLink(page)).toHaveAttribute("aria-current", "page")
  await expect(todayLink(page)).toHaveAttribute("data-variant", "secondary")

  await weightField(page).pressSequentially("731")
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(0)
  await todayLink(page).click()

  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  await expect(page.getByRole("alertdialog")).toHaveCount(0)
  await expect(weightField(page)).toHaveValue("73.1")
})

test("from another date, the sidebar button goes to today and keeps the way back", async ({
  page,
}) => {
  await mockApi(page)
  await page.goto("/history")
  await openFromSidebar(page)
  await page.getByRole("button", { name: "Previous day" }).click()
  await expect(todayLink(page)).not.toHaveAttribute("aria-current")
  await expect(todayLink(page)).toHaveAttribute("data-variant", "primary")

  await todayLink(page).click()
  await expect(page).toHaveURL(`/entry?date=${TODAY}`)
  await page.getByRole("button", { name: "Cancel" }).click()

  await expect(page).toHaveURL("/history")
})

test("crossing the limit keeps the date and the unsaved edits", async ({
  page,
}) => {
  await mockApi(page)
  await openEntry(page, STORED_DATE)
  await retype(weightField(page), "731")
  await page.getByRole("textbox", { name: "Notes" }).fill("Rest day")

  for (const size of [NARROW, WIDER, WIDE]) {
    await page.setViewportSize(size)
    await expect(weightField(page)).toHaveValue("73.1")
    await expect(page.getByRole("textbox", { name: "Notes" })).toHaveValue(
      "Rest day",
    )
    await expect(page).toHaveURL(`/entry?date=${STORED_DATE}`)
  }
})

for (const name of ["Weekilo", "History", "Log today"]) {
  test(`leaving through "${name}" with unsaved edits asks once`, async ({
    page,
  }) => {
    await mockApi(page)
    await openEntry(page, EMPTY_DATE)
    await weightField(page).pressSequentially("731")

    const dialog = page.getByRole("alertdialog", { name: "Discard changes?" })
    const link = sidebar(page).getByRole("link", { name })

    await link.click()
    await dialog.getByRole("button", { name: "Keep editing" }).click()
    await expect(dialog).toHaveCount(0)
    await expect(weightField(page)).toHaveValue("73.1")

    await link.click()
    await dialog.getByRole("button", { name: "Discard" }).click()
    await expect(page).not.toHaveURL(`/entry?date=${EMPTY_DATE}`)
    await expect(dialog).toHaveCount(0)
  })
}

for (const size of [NARROW, WIDE, WIDER]) {
  test(`at ${size.width}px a record is created, edited and deleted`, async ({
    page,
  }) => {
    const state = await mockApi(page)

    await page.setViewportSize(size)
    await openEntry(page, EMPTY_DATE)
    await weightField(page).pressSequentially("731")
    await page.getByRole("button", { name: "Save" }).click()
    await expect(page).toHaveURL("/")
    expect(state.puts).toEqual([EMPTY_DATE])

    await openEntry(page, STORED_DATE)
    await retype(weightField(page), "731")
    await page.getByRole("button", { name: "Update" }).click()
    await expect(page).toHaveURL("/")
    expect(state.puts).toEqual([EMPTY_DATE, STORED_DATE])

    await openEntry(page, STORED_DATE)
    await page.getByRole("button", { name: "Delete measurement" }).click()
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Delete" })
      .click()
    await expect(page).toHaveURL("/")
    expect(state.deletedIds).toEqual([`measurement-${STORED_DATE}`])
  })

  test(`at ${size.width}px changing the date with edits asks before loading the other day`, async ({
    page,
  }) => {
    await mockApi(page)
    await page.setViewportSize(size)
    await openEntry(page, EMPTY_DATE)
    await weightField(page).pressSequentially("731")

    const dialog = page.getByRole("alertdialog", { name: "Discard changes?" })

    await page.getByRole("button", { name: "Previous day" }).click()
    await dialog.getByRole("button", { name: "Keep editing" }).click()
    await expect(page).toHaveURL(`/entry?date=${EMPTY_DATE}`)
    await page.getByRole("button", { name: "Previous day" }).click()
    await dialog.getByRole("button", { name: "Discard" }).click()

    await expect(page).toHaveURL("/entry?date=2026-11-11")
    await expect(weightField(page)).toHaveValue("")
  })
}

for (const size of [NARROW, WIDE, WIDER]) {
  test(`at ${size.width}px a hidden field is not drawn, and its empty section leaves no gap`, async ({
    page,
  }) => {
    await page.setViewportSize(size)
    await mockApi(page)
    await openEntry(page, EMPTY_DATE)

    const full = await box(sectionTitle(page, "Scale"))

    await mockApi(page, { fields: ["offProtocol"] })
    await openEntry(page, EMPTY_DATE)

    await expect(page.getByRole("textbox")).toHaveCount(1)
    // An empty right column leaves the left one at its width.
    expect(await columnsOf(page)).toEqual([["Scale", "Context"]])
    expect((await box(sectionTitle(page, "Scale"))).width).toBe(full.width)

    const scaleCard = await box(
      sectionTitle(page, "Scale").locator("xpath=following-sibling::*[1]"),
    )
    const context = await box(sectionTitle(page, "Context"))

    expect(context.y - (scaleCard.y + scaleCard.height)).toBe(16)
  })
}

/** Where the header and its arrows are, which no state may change. */
async function headerFrame(page: Page) {
  return {
    header: await box(header(page)),
    previous: await box(page.getByRole("button", { name: "Previous day" })),
    cancel: await box(page.getByRole("button", { name: "Cancel" })),
  }
}

test("loading, a failed load, offline and a save in progress don't move the header", async ({
  context,
  page,
}) => {
  await mockApi(page)

  const answers: { release?: () => void } = {}
  let fail = true

  await page.route("**/api/measurements/by-date/*", async (route) => {
    await new Promise<void>((resolve) => {
      answers.release = resolve
    })

    if (route.request().method() === "PUT") {
      return json(route, { item: record(EMPTY_DATE) })
    }

    return fail
      ? route.fulfill({ status: 500 })
      : json(route, recordNotFound, 404)
  })
  await page.goto(`/entry?date=${EMPTY_DATE}`)
  await expect(header(page).getByText("Loading")).toBeVisible()

  const loading = await headerFrame(page)

  answers.release?.()
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible()
  expect(await headerFrame(page)).toEqual(loading)

  fail = false
  await page.getByRole("button", { name: "Try again" }).click()
  await expect.poll(() => answers.release).toBeDefined()
  answers.release?.()
  await expectEntryLoaded(page)
  expect(await headerFrame(page)).toEqual(loading)

  await context.setOffline(true)
  await expect(header(page).getByRole("status")).toHaveCount(2)
  expect(await headerFrame(page)).toEqual(loading)

  await context.setOffline(false)
  await weightField(page).pressSequentially("731")
  await page.getByRole("button", { name: "Save" }).click()
  await expect(header(page).getByText("Saving")).toBeVisible()
  expect(await headerFrame(page)).toEqual(loading)
  answers.release?.()
})

for (const language of ["en", "pt-BR", "es"] as const) {
  test(`loading a stored record doesn't move the header in ${language}`, async ({
    page,
  }) => {
    await mockApi(page, { language })

    const lookup: { release?: () => void } = {}

    await page.route("**/api/measurements/by-date/*", async (route) => {
      await new Promise<void>((resolve) => {
        lookup.release = resolve
      })

      return route.fallback()
    })
    await page.goto(`/entry?date=${STORED_DATE}`)

    const cancel = header(page).getByRole("button", {
      name: /^(Cancel|Cancelar)$/,
    })
    const loading = await box(cancel)

    await expect.poll(() => lookup.release).toBeDefined()
    lookup.release?.()
    await expectEntryLoaded(page)
    expect(await box(cancel)).toEqual(loading)
  })
}

test("a page that starts or stops scrolling doesn't move the header", async ({
  page,
}) => {
  // Narrow enough for a scrollbar to push the header.
  await page.setViewportSize({ height: 1200, width: 1200 })
  // A picked joint adds its scale to the stored record.
  await mockApi(page, { jointPain: { kneeRight: 2 } })
  await openEntry(page, EMPTY_DATE)

  // Just tall enough for a new record, so a stored one scrolls.
  const content = await box(page.getByRole("main"))

  await page.setViewportSize({
    height: Math.ceil(content.y + content.height) + 8,
    width: 1200,
  })

  const scrolls = () =>
    page.evaluate(
      () => document.documentElement.scrollHeight > window.innerHeight,
    )
  const cancel = page.getByRole("button", { name: "Cancel" })
  const resting = await box(cancel)

  expect(await scrolls()).toBe(false)
  await openEntry(page, STORED_DATE)
  // The joint's scale opens by height, so the page gets taller after the record loads.
  await expect.poll(scrolls).toBe(true)
  expect(await box(cancel)).toEqual(resting)

  // A dialog locks the scroll, which must not take the scrollbar's width twice.
  await page.getByRole("button", { name: "Delete measurement" }).click()
  await expect(page.getByRole("alertdialog")).toBeVisible()
  expect(await box(page.locator("header button").nth(3))).toEqual(resting)
})

test("leaving for today while a save runs stays on today when it ends", async ({
  page,
}) => {
  await mockApi(page)

  const save: { release?: () => void } = {}

  await page.route("**/api/measurements/by-date/*", async (route) => {
    if (route.request().method() === "PUT") {
      await new Promise<void>((resolve) => {
        save.release = resolve
      })
    }

    return route.fallback()
  })
  await openEntry(page, EMPTY_DATE)
  await weightField(page).pressSequentially("731")
  await page.getByRole("button", { name: "Save" }).click()
  await expect.poll(() => save.release).toBeDefined()

  await todayLink(page).click()
  await page
    .getByRole("alertdialog", { name: "Discard changes?" })
    .getByRole("button", { name: "Discard" })
    .click()
  await expectEntryLoaded(page)
  await expect(weightField(page)).toHaveValue("")
  await expect(page.getByRole("button", { name: "Save" })).toBeEnabled()

  save.release?.()
  await expect(page.locator('[data-slot="toast"]')).toContainText("11/12")
  await expect(page).toHaveURL(`/entry?date=${TODAY}`)
})

for (const language of ["en", "pt-BR", "es"] as const) {
  test(`the header fits at 1024px in ${language}, offline badge included`, async ({
    context,
    page,
  }) => {
    await mockApi(page, { language })
    // A long weekday and month, on a day with no record.
    await openEntry(page, "2026-09-30")
    await context.setOffline(true)
    await expect(header(page).getByRole("status")).toHaveCount(2)

    const actions = header(page).getByRole("button")
    const bounds = await Promise.all((await actions.all()).map(box))
    const badge = await box(header(page).getByRole("status").last())

    for (const current of [...bounds, badge]) {
      expect(current.height).toBeLessThanOrEqual(48)
      expect(current.x + current.width).toBeLessThanOrEqual(WIDE.width - 16)
    }

    // Cancel and Save come last, clear of the badges.
    expect(badge.x + badge.width).toBeLessThanOrEqual(bounds.at(-2)?.x ?? 0)
    expect((await box(header(page))).height).toBeLessThanOrEqual(80)
  })
}

test("Tab goes down the left column, then the right one", async ({ page }) => {
  await mockApi(page)
  await openEntry(page, STORED_DATE)
  await weightField(page).focus()

  const titles: string[] = []

  for (let presses = 0; presses < 40; presses += 1) {
    const title = await page.evaluate(() => {
      const focused = document.activeElement
      const card = focused?.closest('[data-slot="card"]')

      return card?.previousElementSibling?.textContent?.trim() ?? null
    })

    if (title && title !== titles.at(-1)) {
      titles.push(title)
    }

    await page.keyboard.press("Tab")
  }

  // Past the last field the focus wraps around.
  expect(titles.slice(0, 5)).toEqual([
    "Scale",
    "Measurements",
    "Context",
    "How you are",
    "Notes",
  ])
})

test("a focused or invalid field is never hidden behind the header", async ({
  page,
}) => {
  await page.setViewportSize({ height: 300, width: 1024 })
  await mockApi(page)
  await openEntry(page, EMPTY_DATE)

  const below = async (field: Locator) =>
    (await box(field)).y - ((await box(header(page))).height - 1)

  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await weightField(page).focus()
  expect(await below(weightField(page))).toBeGreaterThanOrEqual(0)

  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await page.getByRole("button", { name: "Save" }).click()
  await expect(weightField(page)).toBeFocused()
  await expect.poll(() => below(weightField(page))).toBeGreaterThanOrEqual(0)
})

test.describe("hover", () => {
  // Cuts the transitions, so a computed style is already the hovered one.
  test.use({ contextOptions: { reducedMotion: "reduce" } })

  const nextFrame = (page: Page) =>
    page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    )

  /** What a hover may change: a control's fill and border, and the fill drawn behind a row. */
  const paintOf = (target: Locator) =>
    target.evaluate((element) => {
      const { backgroundColor, borderColor } = getComputedStyle(element)
      const behind = getComputedStyle(element, "::before").backgroundColor

      return `${backgroundColor} | ${borderColor} | ${behind}`
    })

  async function restingPaint(target: Locator) {
    await target.page().mouse.move(0, 0)
    await nextFrame(target.page())

    return paintOf(target)
  }

  async function expectHoverAnswer(target: Locator) {
    const resting = await restingPaint(target)

    await target.hover()
    await expect.poll(() => paintOf(target)).not.toBe(resting)
  }

  async function expectNoHoverAnswer(target: Locator) {
    const resting = await restingPaint(target)

    await target.hover({ force: true })
    await nextFrame(target.page())
    expect(await paintOf(target)).toBe(resting)
  }

  const scale = (page: Page) => page.getByRole("radiogroup", { name: "Mood" })

  test("buttons and scale options answer", async ({ page }) => {
    await mockApi(page)
    await openEntry(page, STORED_DATE)

    for (const target of [
      scale(page).getByRole("radio", { checked: false }).first(),
      header(page).getByRole("button", { name: /^Measurement date/ }),
      header(page).getByRole("button", { name: "Previous day" }),
      header(page).getByRole("button", { name: "Next day" }),
      page.getByRole("button", { name: "Decrease 0.5 hour" }),
      page.getByRole("button", { name: "Increase 0.5 hour" }),
      header(page).getByRole("button", { name: "Cancel" }),
      page.getByRole("button", { name: "Delete measurement" }),
    ]) {
      await expectHoverAnswer(target)
    }
  })

  test("the chosen option and a disabled button stay as they are", async ({
    page,
  }) => {
    await mockApi(page)
    await openEntry(page, STORED_DATE)
    await expectNoHoverAnswer(scale(page).getByRole("radio", { checked: true }))

    await openEntry(page, TODAY)
    await expectNoHoverAnswer(
      header(page).getByRole("button", { name: "Next day" }),
    )
  })

  test("a field shows its border, under the focus and error ones", async ({
    page,
  }) => {
    await mockApi(page)
    await openEntry(page, EMPTY_DATE)

    for (const field of [
      weightField(page),
      page.getByRole("textbox", { name: "Notes" }),
    ]) {
      await expectHoverAnswer(field)
      await field.focus()
      await expectNoHoverAnswer(field)
      await field.blur()
    }

    await page.getByRole("button", { name: "Save" }).click()
    await expect(weightField(page)).toHaveAttribute("aria-invalid", "true")
    await weightField(page).blur()
    await expectNoHoverAnswer(weightField(page))
  })

  test("a switch row answers as a whole", async ({ page }) => {
    await mockApi(page)
    await openEntry(page, EMPTY_DATE)

    await expectHoverAnswer(
      page
        .locator('[data-slot="field-row"]')
        .filter({ hasText: "Off-protocol weigh-in" }),
    )
  })

  test("the calendar's days and month arrows answer", async ({ page }) => {
    await mockApi(page)
    await openEntry(page, STORED_DATE)
    await header(page)
      .getByRole("button", { name: /^Measurement date/ })
      .click()

    const calendar = page.getByRole("dialog")

    await expectHoverAnswer(
      calendar.getByRole("button", { name: /November 5th/ }),
    )
    await expectHoverAnswer(
      calendar.getByRole("button", { name: /Previous Month/i }),
    )
    await expectNoHoverAnswer(
      calendar.getByRole("button", { name: /November 10th/ }),
    )
  })
})
