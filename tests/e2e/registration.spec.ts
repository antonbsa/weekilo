import type {
  OptionalMeasurementField,
  SessionUser,
} from "../../contracts/auth"
import type { JointPain } from "../../contracts/measurements"
import { UnauthorizedError } from "../../infra/errors"
import {
  expect,
  type Locator,
  type Page,
  type Route,
  signedInSession,
  test,
  noEventDays,
  highlightOf,
} from "./fixtures"
import { expectEntryLoaded, openEntry } from "./open-entry"

type StoredMeasurement = {
  id: string
  date: string
  weightKg: number
  bodyFatPercentage: number | null
  musclePercentage: number | null
  restingMetabolismKcal: number | null
  waistCm: number | null
  sleepHours: number | null
  disposition: number | null
  energy: number | null
  alcohol: number | null
  offProtocol: true | null
  sick: true | null
  jointPain: JointPain
  notes: string | null
  createdAt: string
  updatedAt: string
}

type ApiState = {
  deletedIds: string[]
  listQueries: string[]
  puts: Array<{ body: unknown; date: string }>
}

const EXISTING_DATE = "2026-06-10"
const PREVIOUS_DATE = "2026-06-09"

function createMeasurement(
  overrides: Partial<StoredMeasurement> & { date: string },
): StoredMeasurement {
  return {
    bodyFatPercentage: null,
    createdAt: "2026-06-09T12:00:00.000Z",
    disposition: null,
    energy: null,
    alcohol: null,
    offProtocol: null,
    sick: null,
    jointPain: {},
    id: `measurement-${overrides.date}`,
    musclePercentage: null,
    notes: null,
    restingMetabolismKcal: null,
    sleepHours: null,
    updatedAt: "2026-06-09T12:00:00.000Z",
    waistCm: null,
    weightKg: 72.9,
    ...overrides,
  }
}

const existingMeasurement = createMeasurement({
  bodyFatPercentage: 20,
  date: EXISTING_DATE,
  disposition: 4,
  musclePercentage: 40,
  notes: "Em jejum",
  restingMetabolismKcal: 1700,
  sleepHours: 7.5,
  waistCm: 80.5,
  weightKg: 72,
})

const previousMeasurement = createMeasurement({
  bodyFatPercentage: 20.4,
  date: PREVIOUS_DATE,
  disposition: 3,
  sleepHours: 6.5,
  waistCm: 81,
  weightKg: 72.6,
})

async function mockApi(
  page: Page,
  options: {
    failPut?: boolean
    heightCm?: number | null
    listDelayAfterSaveMs?: number
    lookupDelayMs?: number
    measurementFields?: OptionalMeasurementField[]
    putDelayMs?: number
    records?: StoredMeasurement[]
    units?: Pick<SessionUser, "lengthUnit" | "weightUnit">
  } = {},
): Promise<ApiState> {
  const state: ApiState = { deletedIds: [], listQueries: [], puts: [] }
  const records = options.records ?? []
  const sessionUser = {
    ...signedInSession.user,
    language: "en" as const,
    measurementFields:
      options.measurementFields ?? signedInSession.user.measurementFields,
    ...options.units,
  }

  await page.route("**/api/auth/session", (route) =>
    json(route, { user: sessionUser }),
  )
  await page.route("**/api/me", (route) => {
    Object.assign(sessionUser, route.request().postDataJSON())

    return json(route, { user: sessionUser })
  })
  await page.route("**/api/goal", (route) =>
    json(route, { goal: null, startReference: {} }),
  )
  await page.route("**/api/dashboard/weekly", (route) => {
    const emptyWeek = {
      averages: {
        bmi: null,
        bodyFatKg: null,
        bodyFatPercentage: null,
        muscleKg: null,
        musclePercentage: null,
        restingMetabolismKcal: null,
        jointPain: {},
        weightKg: null,
      },
      eventDays: noEventDays,
      isCurrentWeek: true,
      isPartialWeek: true,
      measurementCount: 0,
      weekEndDate: "2026-06-14",
      weekStartDate: "2026-06-08",
    }

    return json(route, {
      current: emptyWeek,
      previous: { ...emptyWeek, isCurrentWeek: false, isPartialWeek: false },
    })
  })
  await page.route("**/api/history/weeks*", (route) =>
    route.fulfill({
      body: JSON.stringify({ nextBefore: null, weeks: [] }),
      contentType: "application/json",
      status: 200,
    }),
  )
  await page.route("**/api/trends", (route) =>
    json(route, {
      points: records
        .map((record) => ({ ...record, bmi: null }))
        .sort((a, b) => a.date.localeCompare(b.date)),
    }),
  )
  await page.route("**/api/measurements?*", async (route) => {
    const url = new URL(route.request().url())

    state.listQueries.push(url.search)

    if (options.listDelayAfterSaveMs && state.puts.length > 0) {
      await new Promise((resolve) =>
        setTimeout(resolve, options.listDelayAfterSaveMs),
      )
    }

    const from = url.searchParams.get("from")
    const to = url.searchParams.get("to")
    const limit = Number(url.searchParams.get("limit") ?? "30")
    const items = records
      .filter((record) => !from || record.date >= from)
      .filter((record) => !to || record.date <= to)
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, limit)
      .map((record) => ({
        ...record,
        derived: { bmi: 25, bodyFatKg: null, muscleKg: null },
      }))

    return json(route, { items })
  })
  await page.route("**/api/measurements/by-date/*", async (route) => {
    const request = route.request()
    const date = new URL(request.url()).pathname.split("/").pop() ?? ""

    if (request.method() === "GET") {
      if (options.lookupDelayMs) {
        await new Promise((resolve) =>
          setTimeout(resolve, options.lookupDelayMs),
        )
      }

      const record = records.find((item) => item.date === date)

      if (!record) {
        return json(route, { message: "Medida não encontrada." }, 404)
      }

      return json(route, {
        heightCm: options.heightCm === undefined ? 180 : options.heightCm,
        item: record,
      })
    }

    state.puts.push({ body: request.postDataJSON(), date })

    if (options.putDelayMs) {
      await new Promise((resolve) => setTimeout(resolve, options.putDelayMs))
    }

    if (options.failPut) {
      return json(route, { message: "Falha ao salvar." }, 500)
    }

    const saved = createMeasurement({ date, ...request.postDataJSON() })

    const index = records.findIndex((item) => item.date === date)

    if (index === -1) {
      records.push(saved)
    } else {
      records[index] = saved
    }

    return json(route, { item: saved })
  })
  await page.route("**/api/measurements/*", (route) => {
    const request = route.request()

    if (request.method() === "DELETE") {
      const id = request.url().split("/").pop() ?? ""

      state.deletedIds.push(id)
      const index = records.findIndex((item) => item.id === id)

      if (index >= 0) {
        records.splice(index, 1)
      }

      return json(route, { ok: true })
    }

    return route.fallback()
  })

  return state
}

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({
    body: JSON.stringify(body),
    contentType: "application/json",
    status,
  })
}

function getToday(): string {
  const today = new Date()

  return [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, "0"),
    String(today.getDate()).padStart(2, "0"),
  ].join("-")
}

function formatDayMonth(isoDate: string): string {
  const [, month, day] = isoDate.split("-")

  return `${month}/${day}`
}

const field = (page: Page, label: string) =>
  page.getByLabel(label, { exact: true })

/**
 * Empties a masked field one Backspace per digit. Select-all is avoided because
 * the field's deferred focus handler can collapse the selection before the delete.
 */
async function clearField(page: Page, label: string) {
  const input = field(page, label)
  const digitCount = (await input.inputValue()).replace(/\D/g, "").length

  // Playwright puts the caret at the start of a field it focuses.
  await input.press("End")

  for (let i = 0; i < digitCount; i++) {
    await input.press("Backspace")
  }

  await expect(input).toHaveValue("")
}

async function paste(page: Page, label: string, text: string) {
  await field(page, label).evaluate((input, value) => {
    const data = new DataTransfer()

    data.setData("text", value)
    input.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    )
  }, text)
}

test("creates a measurement for today and returns to Home", async ({
  page,
}) => {
  const state = await mockApi(page, { records: [previousMeasurement] })

  await page.goto("/")
  await page.getByRole("link", { name: "Log measurement" }).click()

  await expect(page).toHaveURL(`/entry?date=${getToday()}`)
  await expect(page.getByText("New measurement", { exact: true })).toBeVisible()
  await expect(page.getByText("Calculated", { exact: true })).toHaveCount(0)
  await expect(
    page.getByRole("button", { name: "Delete measurement" }),
  ).toHaveCount(0)
  await expect(page.getByRole("link", { name: "Log measurement" })).toHaveCount(
    0,
  )
  await expect(field(page, "Weight")).toHaveValue("")
  await expect(field(page, "Sleep")).toHaveValue("")

  await field(page, "Weight").pressSequentially("724")
  await expect(field(page, "Weight")).toHaveValue("72.4")
  await field(page, "Body fat").pressSequentially("148")
  await field(page, "Metabolism").pressSequentially("1700")
  await field(page, "Waist").pressSequentially("805")
  await page.getByRole("radio", { name: "5" }).click()
  await page.getByLabel("Notes").fill("  Sem café  ")
  await page.getByRole("button", { name: "Save" }).click()

  await expect(page).toHaveURL("/")
  await expect(
    page.locator('[data-slot="toast-region"]').getByRole("status"),
  ).toHaveText(`Measurement from ${formatDayMonth(getToday())} saved`)
  expect(state.puts).toEqual([
    {
      body: {
        alcohol: null,
        bodyFatPercentage: 14.8,
        disposition: 5,
        energy: null,
        musclePercentage: null,
        offProtocol: null,
        notes: "Sem café",
        restingMetabolismKcal: 1700,
        sick: null,
        jointPain: {},
        sleepHours: null,
        waistCm: 80.5,
        weightKg: 72.4,
      },
      date: getToday(),
    },
  ])
})

test("Home shows the updated 7-day average right after saving, without a stale frame", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(2026, 5, 12, 12))
  // The post-save list is slow, so Home showing the pre-save cache would be visible.
  await mockApi(page, {
    listDelayAfterSaveMs: 600,
    lookupDelayMs: 400,
    records: [previousMeasurement],
  })

  await page.goto("/")
  await expect(page.getByRole("region", { name: "Last 7 days" })).toContainText(
    "72.6",
  )
  await page.getByRole("link", { name: "Log measurement" }).click()
  await expectEntryLoaded(page)
  await field(page, "Weight").pressSequentially("724")
  await page.getByRole("button", { name: "Save" }).click()

  await expect(page).toHaveURL("/")
  // A one-shot read: web-first assertions would retry until the refetch lands and hide the stale frame.
  const overview = await page
    .getByLabel("Last 7 days", { exact: true })
    .innerText()

  // The 7-day average now includes the new record (72,6 and 72,4).
  expect(overview).not.toContain("72.6")
  expect(overview).toContain("72.5")
})

test("saving shows a spinner and keeps the footer button width", async ({
  page,
}) => {
  await mockApi(page, { putDelayMs: 800 })
  await openEntry(page, "2026-06-10")
  await field(page, "Weight").pressSequentially("724")

  const save = page.getByRole("button", { name: "Save" })
  const labelWidth = (
    await save.locator('[data-slot="busy-label"]').boundingBox()
  )?.width

  await save.click()

  const saving = page.getByRole("button", { name: "Saving" })
  const spinner = saving.locator('[data-slot="spinner"]')

  await expect(spinner).toBeVisible()
  await expect(spinner).toHaveAttribute("aria-hidden", "true")
  expect(
    (await saving.locator('[data-slot="busy-label"]').boundingBox())?.width,
  ).toBe(labelWidth)
})

test("masks typing, deleting and pasting in numeric fields", async ({
  page,
}) => {
  await mockApi(page)
  await openEntry(page, "2026-06-10")

  const weight = field(page, "Weight")

  await weight.pressSequentially("00724")
  await expect(weight).toHaveValue("72.4")
  await weight.press("Backspace")
  await expect(weight).toHaveValue("7.2")
  // Leaving the field first, so filling it again doesn't advance focus.
  await page.getByLabel("Notes").focus()
  await weight.press("End")
  await weight.pressSequentially("99999")
  await expect(weight).toHaveValue("729.9")

  await weight.press("Control+a")
  await weight.press("Backspace")
  await expect(weight).toHaveValue("")

  await paste(page, "Weight", "72.4")
  await expect(weight).toHaveValue("72.4")
  await paste(page, "Weight", "73,1")
  await expect(weight).toHaveValue("73.1")

  const metabolism = field(page, "Metabolism")

  await metabolism.pressSequentially("1700")
  await expect(metabolism).toHaveValue("1700")
  await metabolism.pressSequentially("5")
  await expect(metabolism).toHaveValue("1700")

  const sleep = field(page, "Sleep")

  await sleep.pressSequentially("2405")
  await expect(sleep).toHaveValue("24.0")
})

/** The viewport point between the characters `index - 1` and `index` of a right-aligned value. */
async function caretPoint(input: Locator, index: number) {
  await input.scrollIntoViewIfNeeded()

  return input.evaluate((el: HTMLInputElement, at) => {
    const style = getComputedStyle(el)
    const rest = document.createElement("span")

    rest.style.font = style.font
    rest.style.fontVariantNumeric = style.fontVariantNumeric
    rest.style.letterSpacing = style.letterSpacing
    rest.style.position = "absolute"
    rest.textContent = el.value.slice(at)
    document.body.append(rest)

    const box = el.getBoundingClientRect()
    const x =
      box.right -
      parseFloat(style.paddingRight) -
      parseFloat(style.borderRightWidth) -
      rest.getBoundingClientRect().width

    rest.remove()

    return { x, y: box.top + box.height / 2 }
  }, index)
}

async function clickCaret(page: Page, input: Locator, index: number) {
  const { x, y } = await caretPoint(input, index)

  await page.mouse.click(x, y)
}

const selectionOf = (input: Locator) =>
  input.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])

test.describe("with a mouse", () => {
  async function openFilled(page: Page) {
    await mockApi(page, { records: [existingMeasurement] })
    await openEntry(page, EXISTING_DATE)

    const weight = field(page, "Weight")

    await paste(page, "Weight", "72.4")
    await expect(weight).toHaveValue("72.4")

    return weight
  }

  test("a click places the caret, and editing keeps it there", async ({
    page,
  }) => {
    const weight = await openFilled(page)

    await clickCaret(page, weight, 1)
    // Outlasts a deferred move of the caret.
    await page.waitForTimeout(100)
    expect(await selectionOf(weight)).toEqual([1, 1])

    await page.keyboard.type("5")
    await expect(weight).toHaveValue("752.4")
    expect(await selectionOf(weight)).toEqual([2, 2])

    // Past the limit of four digits.
    await page.keyboard.type("1")
    await expect(weight).toHaveValue("752.4")
    expect(await selectionOf(weight)).toEqual([2, 2])

    await page.keyboard.press("Delete")
    await expect(weight).toHaveValue("75.4")
    await page.keyboard.press("Backspace")
    await expect(weight).toHaveValue("7.4")
    expect(await selectionOf(weight)).toEqual([1, 1])
    await expect(weight).toBeFocused()
  })

  test("a selected digit is replaced without moving to the next field", async ({
    page,
  }) => {
    await mockApi(page, { records: [existingMeasurement] })
    await openEntry(page, EXISTING_DATE)

    const bodyFat = field(page, "Body fat")

    await paste(page, "Body fat", "14.8")
    await clickCaret(page, bodyFat, 4)
    await page.keyboard.press("Shift+ArrowLeft")
    await page.keyboard.type("9")

    await expect(bodyFat).toHaveValue("14.9")
    await expect(bodyFat).toBeFocused()
  })

  test("a double click and a drag select, and typing replaces the selection", async ({
    page,
  }) => {
    const weight = await openFilled(page)
    const { x, y } = await caretPoint(weight, 1)

    await page.mouse.dblclick(x, y)
    expect(await selectionOf(weight)).toEqual([0, 4])
    await expect(highlightOf(weight)).toHaveCount(0)
    await page.keyboard.type("8")
    await expect(weight).toHaveValue("0.8")

    await paste(page, "Weight", "72.4")
    await page.getByLabel("Notes").click()

    const from = await caretPoint(weight, 0)
    const to = await caretPoint(weight, 1)

    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(to.x, to.y, { steps: 5 })
    await page.mouse.up()
    expect(await selectionOf(weight)).toEqual([0, 1])
    await page.keyboard.type("6")
    await expect(weight).toHaveValue("62.4")
  })

  test("Tab selects the value, and typing it anew advances", async ({
    page,
  }) => {
    await mockApi(page, { records: [existingMeasurement] })
    await openEntry(page, EXISTING_DATE)

    const weight = field(page, "Weight")
    const bodyFat = field(page, "Body fat")

    await paste(page, "Body fat", "14.8")
    await weight.focus()
    await page.keyboard.press("Tab")
    await expect(bodyFat).toBeFocused()
    await page.waitForTimeout(100)
    expect(await selectionOf(bodyFat)).toEqual([0, 4])

    await page.keyboard.type("153")
    await expect(bodyFat).toHaveValue("15.3")
    await expect(field(page, "Muscle")).toBeFocused()
  })
})

test.describe("on a phone", () => {
  test.use({ hasTouch: true, isMobile: true })

  test("tapping a filled measurement or its label highlights the value to replace", async ({
    page,
  }) => {
    await mockApi(page, { records: [existingMeasurement] })
    await openEntry(page, EXISTING_DATE)

    const weight = field(page, "Weight")
    const value = await weight.inputValue()

    await weight.tap()
    await expect(highlightOf(weight)).toBeVisible()
    await page.getByLabel("Notes").tap()
    await expect(highlightOf(weight)).toHaveCount(0)
    await expect(weight).toHaveValue(value)

    await page.locator('label[for="field-weightKg"]').tap()
    await expect(highlightOf(weight)).toBeVisible()
    await page.keyboard.type("731")
    await expect(weight).toHaveValue("73.1")
  })

  test("the automatic advance and the keyboard's arrows highlight a filled field", async ({
    page,
  }) => {
    await mockApi(page, { records: [existingMeasurement] })
    await openEntry(page, EXISTING_DATE)

    const weight = field(page, "Weight")
    const bodyFat = field(page, "Body fat")

    await weight.tap()
    await page.keyboard.type("1005")
    await expect(bodyFat).toBeFocused()
    await expect(highlightOf(bodyFat)).toBeVisible()

    // The arrows move focus as Tab does.
    await page.keyboard.press("Shift+Tab")
    await expect(weight).toBeFocused()
    await expect(highlightOf(weight)).toBeVisible()
    await expect(highlightOf(bodyFat)).toHaveCount(0)
  })

  test("pasting replaces a highlighted value", async ({ page }) => {
    await mockApi(page, { records: [existingMeasurement] })
    await openEntry(page, EXISTING_DATE)

    const weight = field(page, "Weight")

    await weight.tap()
    await expect(highlightOf(weight)).toBeVisible()
    await paste(page, "Weight", "72.0")
    await expect(highlightOf(weight)).toHaveCount(0)
    await page.keyboard.press("Backspace")
    await expect(weight).toHaveValue("7.2")
  })

  test("an empty field shows no highlight", async ({ page }) => {
    await mockApi(page, { records: [] })
    await openEntry(page, EXISTING_DATE)

    const weight = field(page, "Weight")

    await weight.tap()
    await expect(weight).toBeFocused()
    await expect(highlightOf(weight)).toHaveCount(0)
  })
})

test("an account in lb and in enters a measurement in them and reads it back unchanged", async ({
  page,
}) => {
  const state = await mockApi(page, {
    records: [],
    units: { lengthUnit: "in", weightUnit: "lb" },
  })

  await openEntry(page, EXISTING_DATE)

  await field(page, "Weight").pressSequentially("1805")
  await expect(field(page, "Weight")).toHaveValue("180.5")
  await expect(page.getByText("lb", { exact: true })).toBeVisible()
  await field(page, "Waist").pressSequentially("325")
  await expect(page.getByText("in", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Save" }).click()

  await expect(page).toHaveURL("/")
  expect(state.puts).toMatchObject([
    { body: { waistCm: 82.55, weightKg: 81.87 }, date: EXISTING_DATE },
  ])

  await openEntry(page, EXISTING_DATE)

  await expect(field(page, "Weight")).toHaveValue("180.5")
  await expect(field(page, "Waist")).toHaveValue("32.5")
})

test("an out-of-range weight in lb names the limits in lb", async ({
  page,
}) => {
  await mockApi(page, { units: { lengthUnit: "cm", weightUnit: "lb" } })
  await openEntry(page, EXISTING_DATE)

  await field(page, "Weight").pressSequentially("400")
  await field(page, "Weight").blur()

  await expect(
    page.getByText("Use a value between 44.1 and 661.3 lb."),
  ).toBeVisible()
})

test("loads a past date for editing with calculated values and previous hints", async ({
  page,
}) => {
  const state = await mockApi(page, {
    records: [existingMeasurement, previousMeasurement],
  })

  await openEntry(page, EXISTING_DATE)

  await expect(page.getByText("Editing", { exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Update" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0)
  await expect(field(page, "Weight")).toHaveValue("72.0")
  await expect(field(page, "Body fat")).toHaveValue("20.0")
  await expect(field(page, "Muscle")).toHaveValue("40.0")
  await expect(field(page, "Metabolism")).toHaveValue("1700")
  await expect(field(page, "Waist")).toHaveValue("80.5")
  await expect(field(page, "Sleep")).toHaveValue("7.5")
  await expect(page.getByRole("radio", { name: "4" })).toHaveAttribute(
    "aria-checked",
    "true",
  )
  await expect(page.getByLabel("Notes")).toHaveValue("Em jejum")

  const calculated = page.getByRole("group", {
    name: "Calculated values, read-only",
  })

  await expect(calculated).toContainText("22.2")
  await expect(calculated).toContainText("14.4kg")
  await expect(calculated).toContainText("28.8kg")

  await expect(page.getByText("previous: 72.6")).toBeVisible()
  await expect(field(page, "Waist")).toHaveAccessibleDescription(
    "1 day ago: 81.0",
  )
  await expect(page.getByText("previous: 3")).toBeVisible()
  expect(
    state.listQueries.some((query) => query.includes("to=2026-06-09")),
  ).toBe(true)

  // Calculated values follow the typed weight and blank out when it is invalid.
  await clearField(page, "Weight")
  await field(page, "Weight").pressSequentially("75")
  await expect(field(page, "Weight")).toHaveValue("7.5")
  await expect(calculated).not.toContainText("22.2")
  await expect(calculated).toContainText("—")
})

const waistRecord = createMeasurement({ date: "2026-06-01", waistCm: 84 })

test("the waist hint reaches past the previous record and counts its age to the open date", async ({
  page,
}) => {
  await mockApi(page, {
    records: [
      waistRecord,
      createMeasurement({ date: "2026-06-06", weightKg: 72.6 }),
    ],
  })
  await openEntry(page, "2026-06-07")

  const waist = field(page, "Waist")

  await expect(waist).toHaveAccessibleDescription("6 days ago: 84.0")
  await expect(page.getByText("previous: 72.6")).toBeVisible()

  await page.getByRole("button", { name: "Next day" }).click()
  await expect(waist).toHaveAccessibleDescription("7 days ago: 84.0")

  await openEntry(page, "2026-06-01")
  await expect(field(page, "Weight")).toHaveValue("72.9")
  await expect(waist).toHaveAccessibleDescription("")
})

test("the waist hint follows the account's language and length unit", async ({
  page,
}) => {
  await mockApi(page, { records: [waistRecord] })
  await page.route("**/api/auth/session", (route) =>
    json(route, { user: { ...signedInSession.user, lengthUnit: "in" } }),
  )
  await openEntry(page, "2026-06-10")

  await expect(field(page, "Cintura")).toHaveAccessibleDescription(
    "há 9 dias: 33,1",
  )
})

test("a waist saved offline becomes the hint of the next days", async ({
  page,
}) => {
  await mockApi(page, { records: [waistRecord] })
  const net = await simulateNetwork(page)

  await openEntry(page, "2026-06-08")
  await expect(field(page, "Waist")).toHaveAccessibleDescription(
    "7 days ago: 84.0",
  )
  // The cache is written to the device a moment after the data arrives.
  await page.waitForTimeout(1500)
  net.offline = true
  await field(page, "Weight").pressSequentially("725")
  await field(page, "Waist").pressSequentially("830")
  await page.getByRole("button", { name: "Save" }).click()
  await expect(page.locator("[data-slot=sync-strip]")).toContainText("1 change")

  await openEntry(page, "2026-06-10")
  await expect(field(page, "Waist")).toHaveAccessibleDescription(
    "2 days ago: 83.0",
  )
})

test("a waist saved online is the hint of the next days without a network", async ({
  page,
}) => {
  await mockApi(page, { records: [waistRecord] })
  const net = await simulateNetwork(page)

  await openEntry(page, "2026-06-09")
  await expect(field(page, "Waist")).toHaveAccessibleDescription(
    "8 days ago: 84.0",
  )
  await field(page, "Weight").pressSequentially("725")
  await field(page, "Waist").pressSequentially("830")
  await page.getByRole("button", { name: "Save" }).click()
  await expect(page).toHaveURL("/")
  // The cache is written to the device a moment after the data arrives.
  await page.waitForTimeout(1500)
  net.offline = true

  await openEntry(page, "2026-06-10")
  await expect(field(page, "Waist")).toHaveAccessibleDescription(
    "1 day ago: 83.0",
  )
  expect(await waistLook(page)).toEqual(NOT_DUE)
})

/** Whether the waist card and its input carry the highlight's fills, and the hint its clock. */
function waistLook(page: Page) {
  return field(page, "Waist").evaluate((input) => {
    const card = input.closest("[data-slot=card]")!
    const root = getComputedStyle(document.documentElement)
    const resolve = (token: string) => {
      const probe = document.body.appendChild(document.createElement("i"))
      probe.style.backgroundColor = root.getPropertyValue(token)
      const color = getComputedStyle(probe).backgroundColor
      probe.remove()

      return color
    }

    return {
      card: getComputedStyle(card).backgroundColor === resolve("--due"),
      clock: card.querySelector("[data-slot=field-description] svg") !== null,
      input: getComputedStyle(input).backgroundColor === resolve("--due-input"),
    }
  })
}

const DUE = { card: true, clock: true, input: true }
const NOT_DUE = { card: false, clock: false, input: false }

test("filling the waist removes the highlight and keeps the hint, and clearing it brings the highlight back", async ({
  page,
}) => {
  await mockApi(page, { records: [waistRecord] })
  await openEntry(page, "2026-06-10")

  const waist = field(page, "Waist")

  await expect(waist).toHaveAccessibleDescription("9 days ago: 84.0")
  expect(await waistLook(page)).toEqual(DUE)

  const before = await waist.boundingBox()

  await waist.pressSequentially("8")
  await expect(waist).toHaveAccessibleDescription("9 days ago: 84.0")
  expect(await waistLook(page)).toEqual(NOT_DUE)
  expect(await waist.boundingBox()).toEqual(before)

  await clearField(page, "Waist")
  expect(await waistLook(page)).toEqual(DUE)
})

test("an account that hides waist sees neither the age nor the highlight, even on a record that has one", async ({
  page,
}) => {
  await mockApi(page, {
    measurementFields: ["bodyFatPercentage"],
    records: [
      waistRecord,
      createMeasurement({ date: "2026-06-10", waistCm: 83 }),
    ],
  })
  await openEntry(page, "2026-06-09")
  await expect(field(page, "Waist")).toHaveCount(0)

  await openEntry(page, "2026-06-10")
  await clearField(page, "Waist")
  await expect(field(page, "Waist")).toHaveAccessibleDescription(
    "previous: 84.0",
  )
  expect(await waistLook(page)).toEqual(NOT_DUE)
})

test("a day whose record is still loading or failed to load is not highlighted", async ({
  page,
}) => {
  await mockApi(page, { records: [waistRecord] })
  const lookup = { failed: false }
  await page.route("**/api/measurements/by-date/2026-06-10", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000))
    lookup.failed = true
    await json(route, { message: "Falha." }, 500)
  })
  await page.goto("/entry?date=2026-06-10")
  await expect(field(page, "Waist")).toHaveAccessibleDescription(
    "9 days ago: 84.0",
  )
  expect(lookup.failed).toBe(false)
  expect(await waistLook(page)).toEqual(NOT_DUE)

  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible()
  expect(await waistLook(page)).toEqual(NOT_DUE)
})

test("without the history on the device, the hint uses the previous record and offline saves", async ({
  page,
}) => {
  await mockApi(page, {
    records: [{ ...previousMeasurement, date: "2026-06-05" }],
  })
  await page.route("**/api/trends", (route) =>
    route.abort("internetdisconnected"),
  )
  const net = await simulateNetwork(page)

  await openEntry(page, "2026-06-08")
  await expect(field(page, "Waist")).toHaveAccessibleDescription(
    "3 days ago: 81.0",
  )
  net.offline = true
  await field(page, "Weight").pressSequentially("725")
  await field(page, "Waist").pressSequentially("830")
  await page.getByRole("button", { name: "Save" }).click()
  await expect(page.locator("[data-slot=sync-strip]")).toContainText("1 change")

  await openEntry(page, "2026-06-10")
  await expect(field(page, "Waist")).toHaveAccessibleDescription(
    "2 days ago: 83.0",
  )
})

test("saving does not wait for the measurement history to reload", async ({
  page,
}) => {
  const state = await mockApi(page, { records: [waistRecord] })
  await page.route("**/api/trends", (route) =>
    // Never answered after the save.
    state.puts.length > 0 ? undefined : route.fallback(),
  )
  await openEntry(page, "2026-06-10")
  await expect(field(page, "Waist")).toHaveAccessibleDescription(
    "9 days ago: 84.0",
  )
  await field(page, "Weight").pressSequentially("725")
  await page.getByRole("button", { name: "Save" }).click()

  await expect(page).toHaveURL("/")
})

for (const [language, waistLabel, hint] of [
  ["en", "Waist", "13 days ago: 104.0"],
  ["pt-BR", "Cintura", "há 13 dias: 104,0"],
  ["es", "Cintura", "hace 13 días: 104,0"],
] as const) {
  test(`the highlighted waist hint fits on one line at 360px in ${language}`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: 800, width: 360 })
    await mockApi(page, { records: [{ ...waistRecord, waistCm: 104 }] })
    await page.route("**/api/auth/session", (route) =>
      json(route, { user: { ...signedInSession.user, language } }),
    )
    await openEntry(page, "2026-06-14")
    await expect(field(page, waistLabel)).toHaveAccessibleDescription(hint)

    const box = await page.locator("#field-waistCm-hint").boundingBox()

    expect(box?.height).toBe(16)
  })
}

/** Contrast between the waist input's fill and its card's, read off a canvas so any color format compares. */
function waistContrast(page: Page) {
  return field(page, "Waist").evaluate((input) => {
    const context = document.createElement("canvas").getContext("2d")!
    const luminance = (element: Element) => {
      context.fillStyle = getComputedStyle(element).backgroundColor
      context.fillRect(0, 0, 1, 1)
      const [r, g, b] = [...context.getImageData(0, 0, 1, 1).data].map(
        (channel) => {
          const c = channel / 255

          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
        },
      )

      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const [dark, light] = [
      luminance(input),
      luminance(input.closest("[data-slot=card]")!),
    ].sort((a, b) => a - b)

    return (light + 0.05) / (dark + 0.05)
  })
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`the highlighted waist input stands out from its card as much as the normal one in ${colorScheme}`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme })
    await mockApi(page, { records: [waistRecord] })
    await openEntry(page, "2026-06-10")
    await expect.poll(() => waistLook(page)).toEqual(DUE)

    const highlighted = await waistContrast(page)

    await field(page, "Waist").pressSequentially("8")
    await expect.poll(() => waistLook(page)).toEqual(NOT_DUE)

    expect(highlighted).toBeGreaterThanOrEqual(await waistContrast(page))
  })
}

test("editing without a height shows BMI as a dash and the other calculated values", async ({
  page,
}) => {
  await mockApi(page, {
    heightCm: null,
    records: [existingMeasurement, previousMeasurement],
  })

  await openEntry(page, EXISTING_DATE)

  const calculated = page.getByRole("group", {
    name: "Calculated values, read-only",
  })

  await expect(calculated.getByText("BMI").locator("..")).toContainText("—")
  await expect(calculated).toContainText("14.4kg")
  await expect(calculated).toContainText("28.8kg")
})

test("saving an edit clears emptied fields with null", async ({ page }) => {
  const state = await mockApi(page, { records: [existingMeasurement] })

  await openEntry(page, EXISTING_DATE)
  await expect(field(page, "Weight")).toHaveValue("72.0")

  await clearField(page, "Weight")
  await field(page, "Weight").pressSequentially("731")
  await clearField(page, "Waist")
  await clearField(page, "Sleep")
  await page.getByRole("radio", { name: "4" }).click()
  await page.getByLabel("Notes").fill("   ")
  await page.getByRole("button", { name: "Update" }).click()

  await expect(page).toHaveURL("/")
  expect(state.puts).toEqual([
    {
      body: {
        alcohol: null,
        bodyFatPercentage: 20,
        disposition: null,
        energy: null,
        musclePercentage: 40,
        notes: null,
        offProtocol: null,
        restingMetabolismKcal: 1700,
        sick: null,
        jointPain: {},
        sleepHours: null,
        waistCm: null,
        weightKg: 73.1,
      },
      date: EXISTING_DATE,
    },
  ])
})

test("sleep stepper starts from the previous value and steps by half an hour", async ({
  page,
}) => {
  await mockApi(page, { records: [previousMeasurement] })
  await openEntry(page, "2026-06-10")

  const sleep = field(page, "Sleep")

  await expect(sleep).toHaveValue("")
  await page.getByRole("button", { name: "Increase 0.5 hour" }).click()
  await expect(sleep).toHaveValue("6.5")
  await page.getByRole("button", { name: "Increase 0.5 hour" }).click()
  await expect(sleep).toHaveValue("7.0")
  await page.getByRole("button", { name: "Decrease 0.5 hour" }).click()
  await page.getByRole("button", { name: "Decrease 0.5 hour" }).click()
  await expect(sleep).toHaveValue("6.0")
})

test("sleep stepper buttons keep focus on the sleep input", async ({
  page,
}) => {
  await mockApi(page, { records: [previousMeasurement] })
  await openEntry(page, "2026-06-10")

  const sleep = field(page, "Sleep")

  await sleep.focus()
  await page.getByRole("button", { name: "Increase 0.5 hour" }).click()
  await expect(sleep).toHaveValue("6.5")
  await expect(sleep).toBeFocused()
})

test("validation shows reserved-slot errors and focuses the first invalid field", async ({
  page,
}) => {
  const state = await mockApi(page)

  await openEntry(page, "2026-06-10")

  const waist = field(page, "Waist")
  const form = page.locator("#registration-form")
  const before = await form.boundingBox()

  // Missing weight and an out-of-range waist and body fat.
  await field(page, "Body fat").pressSequentially("900")
  await waist.pressSequentially("2999")
  await page.getByRole("button", { name: "Save" }).click()

  await expect(page.getByText("Enter your weight.")).toBeVisible()
  await expect(page.getByText("Use a value between 1 and 80 %.")).toBeVisible()
  await expect(
    page.getByText("Use a value between 30 and 250 cm."),
  ).toBeVisible()
  await expect(field(page, "Weight")).toBeFocused()
  await expect(field(page, "Weight")).toHaveAttribute("aria-invalid", "true")
  await expect(field(page, "Muscle")).not.toHaveAttribute("aria-invalid")

  // The error slots are reserved, so showing errors does not resize the form.
  const after = await form.boundingBox()

  expect(after?.height).toBe(before?.height)

  await field(page, "Weight").pressSequentially("3500")
  await expect(field(page, "Weight")).toHaveValue("350.0")
  await expect(
    page.getByText("Use a value between 20 and 300 kg."),
  ).toBeVisible()
  await field(page, "Weight").press("End")
  await field(page, "Weight").press("Backspace")
  await expect(
    page.getByText("Use a value between 20 and 300 kg."),
  ).toHaveCount(0)
  await clearField(page, "Body fat")
  await clearField(page, "Waist")
  await page.getByRole("button", { name: "Save" }).click()

  await expect(page).toHaveURL("/")
  expect(state.puts).toHaveLength(1)
})

test("a failed save keeps the values and shows a persistent failure toast", async ({
  page,
}) => {
  await mockApi(page, { failPut: true })
  await openEntry(page, "2026-06-10")

  await field(page, "Weight").pressSequentially("725")
  await page.getByRole("button", { name: "Save" }).click()

  const toast = page.getByRole("alert")

  await expect(toast).toContainText("Could not save the measurement.")
  await expect(page).toHaveURL(/\/entry/)
  await expect(field(page, "Weight")).toHaveValue("72.5")
  await expect(page.getByRole("button", { name: "Save" })).toBeEnabled()

  const toastBox = await toast.boundingBox()
  const footBox = await page.getByRole("contentinfo").boundingBox()

  expect(toastBox && footBox && toastBox.y + toastBox.height <= footBox.y).toBe(
    true,
  )
  await page.waitForTimeout(3500)
  await expect(toast).toBeVisible()
  await toast.getByRole("button", { name: "Close" }).click()
  await expect(toast).toHaveCount(0)
})

/** Fails every API call but the session check with a network error while `net.offline` holds; registered after `mockApi`, so it runs first. */
async function simulateNetwork(page: Page) {
  const net = { offline: false }

  await page.route("**/api/**", (route) =>
    net.offline && !route.request().url().endsWith("/api/auth/session")
      ? route.abort("internetdisconnected")
      : route.fallback(),
  )

  return net
}

test("saving offline queues the change and sends it on reconnect", async ({
  context,
  page,
}) => {
  const state = await mockApi(page)
  const net = await simulateNetwork(page)

  await openEntry(page, "2026-06-10")
  await field(page, "Weight").pressSequentially("725")
  await context.setOffline(true)
  net.offline = true
  await page.getByRole("button", { name: "Save" }).click()

  await expect(
    page.locator("[data-slot=toast]").getByText(/saved on this device/),
  ).toBeVisible()
  await expect(page).toHaveURL("/")
  await expect(page.locator("[data-slot=sync-strip]")).toContainText("Offline")
  await expect(page.locator("[data-slot=sync-strip]")).toContainText(
    "1 change on this device",
  )
  expect(state.puts).toEqual([])

  await context.setOffline(false)
  net.offline = false

  await expect.poll(() => state.puts.length).toBe(1)
  expect(state.puts[0]).toMatchObject({
    body: { weightKg: 72.5 },
    date: "2026-06-10",
  })
  await expect(page.locator("[data-slot=sync-strip]")).toContainText("Synced")
  await expect(page.locator("[data-slot=sync-strip]")).toContainText(
    "1 change saved",
  )
  // The collapsed strip keeps its last text in the DOM, hidden.
  await expect(page.locator("[data-slot=sync-strip]")).toHaveAttribute(
    "aria-hidden",
    "true",
    { timeout: 6000 },
  )
})

test("two offline saves of a date leave one queued write", async ({ page }) => {
  const state = await mockApi(page)
  const net = await simulateNetwork(page)

  await openEntry(page, "2026-06-10")
  net.offline = true
  await field(page, "Weight").pressSequentially("725")
  await page.getByRole("button", { name: "Save" }).click()
  await expect(page.locator("[data-slot=sync-strip]")).toContainText("1 change")

  await openEntry(page, "2026-06-10")
  await expect(field(page, "Weight")).toHaveValue("72.5")
  await clearField(page, "Weight")
  await field(page, "Weight").pressSequentially("731")
  await page.getByRole("button", { name: "Update" }).click()
  await expect(page.locator("[data-slot=sync-strip]")).toContainText("1 change")

  net.offline = false
  await page.evaluate(() => window.dispatchEvent(new Event("online")))

  await expect.poll(() => state.puts.length).toBe(1)
  expect(state.puts[0].body).toMatchObject({ weightKg: 73.1 })
})

test("a record that changed on the server is not overwritten by a queued save", async ({
  page,
}) => {
  const records = [existingMeasurement]
  const state = await mockApi(page, { records })
  const net = await simulateNetwork(page)

  await openEntry(page, EXISTING_DATE)
  net.offline = true
  await clearField(page, "Weight")
  await field(page, "Weight").pressSequentially("700")
  await page.getByRole("button", { name: "Update" }).click()
  await expect(page.locator("[data-slot=sync-strip]")).toContainText("1 change")

  records[0] = { ...records[0], updatedAt: "2026-06-11T09:00:00.000Z" }
  net.offline = false
  await page.evaluate(() => window.dispatchEvent(new Event("online")))

  await expect(page.getByText(/the record changed elsewhere/)).toBeVisible()
  expect(state.puts).toEqual([])

  await page.getByRole("button", { name: "Discard" }).click()
  await expect(page.locator("[data-slot=failed-change]")).toHaveCount(0)
})

test("Apply mine sends the user's values over a record that changed on the server", async ({
  page,
}) => {
  const records = [existingMeasurement]
  const state = await mockApi(page, { records })
  const net = await simulateNetwork(page)
  const failed = page.locator("[data-slot=failed-change]")

  await openEntry(page, EXISTING_DATE)
  net.offline = true
  await clearField(page, "Weight")
  await field(page, "Weight").pressSequentially("700")
  await page.getByRole("button", { name: "Update" }).click()
  await expect(page.locator("[data-slot=sync-strip]")).toContainText("1 change")

  records[0] = {
    ...records[0],
    updatedAt: "2026-06-11T09:00:00.000Z",
    weightKg: 75,
  }
  net.offline = false
  await page.evaluate(() => window.dispatchEvent(new Event("online")))
  await expect(failed).toContainText("the record changed elsewhere")
  expect(state.puts).toEqual([])

  await page.getByRole("button", { name: "Apply mine" }).click()

  await expect.poll(() => state.puts.length).toBe(1)
  expect(state.puts[0]).toMatchObject({
    body: { weightKg: 70 },
    date: EXISTING_DATE,
  })
  await expect(failed).toHaveCount(0)
})

test("Edit on a save the server refused opens Entry with its values", async ({
  page,
}) => {
  await mockApi(page)
  await page.route("**/api/measurements/by-date/*", (route) =>
    route.request().method() === "PUT"
      ? json(
          route,
          {
            action: "",
            code: "INVALID_MEASUREMENT_INPUT",
            message: "",
            name: "ValidationError",
            statusCode: 400,
          },
          400,
        )
      : route.fallback(),
  )
  const net = await simulateNetwork(page)

  await openEntry(page, "2026-06-10")
  net.offline = true
  await field(page, "Weight").pressSequentially("725")
  await field(page, "Sleep").pressSequentially("75")
  await page.getByRole("button", { name: "Save" }).click()
  await expect(page.locator("[data-slot=sync-strip]")).toContainText("1 change")

  net.offline = false
  await page.evaluate(() => window.dispatchEvent(new Event("online")))
  await page
    .locator("[data-slot=failed-change]")
    .getByRole("button", { name: "Edit" })
    .click()

  await expect(page).toHaveURL("/entry?date=2026-06-10")
  await expect(field(page, "Weight")).toHaveValue("72.5")
  await expect(field(page, "Sleep")).toHaveValue("7.5")
})

test("deleting offline queues the delete and sends it on reconnect", async ({
  page,
}) => {
  const state = await mockApi(page, { records: [existingMeasurement] })
  const net = await simulateNetwork(page)

  await openEntry(page, EXISTING_DATE)
  net.offline = true
  await page.getByRole("button", { name: "Delete measurement" }).click()
  await page.getByRole("button", { name: "Delete", exact: true }).click()

  await expect(page.locator("[data-slot=sync-strip]")).toContainText("1 change")
  expect(state.deletedIds).toEqual([])

  net.offline = false
  await page.evaluate(() => window.dispatchEvent(new Event("online")))

  await expect.poll(() => state.deletedIds).toEqual([existingMeasurement.id])
})

test("offline changes show in the central button, the hints and the calendar", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(2026, 5, 12, 12))
  await mockApi(page, { records: [previousMeasurement, existingMeasurement] })
  const net = await simulateNetwork(page)
  const strip = page.locator("[data-slot=sync-strip]")
  const day = (name: string) =>
    page.getByRole("button", { name: new RegExp(`June ${name}, 2026`) })

  // Moves inside the app, since a reload can come before the cache is stored.
  await openEntry(page, "2026-06-12")
  await expect(page.getByText("previous: 72.0")).toBeVisible()
  await openDateSheet(page)
  await day("10th").click()
  await expect(field(page, "Weight")).toHaveValue("72.0")

  net.offline = true
  await page.getByRole("button", { name: "Delete measurement" }).click()
  await page.getByRole("button", { name: "Delete", exact: true }).click()
  await expect(strip).toContainText("1 change")
  await centralButton(page).click()
  await expect(page.getByText("previous: 72.6")).toBeVisible()
  await openDateSheet(page)
  await expect(day("9th")).toHaveAccessibleName(/has a measurement$/)
  await expect(day("10th")).not.toHaveAccessibleName(/has a measurement/)

  await day("11th").click()
  await expect(page).toHaveURL("/entry?date=2026-06-11")
  await expectEntryLoaded(page)
  await field(page, "Weight").pressSequentially("900")
  await page.getByRole("button", { name: "Save" }).click()
  await expect(strip).toContainText("2 changes")
  await centralButton(page).click()
  await expect(page.getByText("previous: 90.0")).toBeVisible()
  await openDateSheet(page)
  await expect(day("11th")).toHaveAccessibleName(/has a measurement$/)
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog", { name: "Choose a date" })).toHaveCount(
    0,
  )

  await field(page, "Weight").pressSequentially("731")
  await page.getByRole("button", { name: "Save" }).click()
  await expect(page).toHaveURL("/")
  await expect(centralButton(page)).toHaveAttribute(
    "aria-label",
    "Edit today's measurement",
  )
})

test("today's record deleted offline turns the central button back to logging", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(2026, 5, 10, 12))
  await mockApi(page, { records: [existingMeasurement] })
  const net = await simulateNetwork(page)

  await openEntry(page, EXISTING_DATE)
  net.offline = true
  await page.getByRole("button", { name: "Delete measurement" }).click()
  await page.getByRole("button", { name: "Delete", exact: true }).click()

  await expect(page).toHaveURL("/")
  await expect(page.locator("[data-slot=sync-strip]")).toContainText("1 change")
  await expect(centralButton(page)).toHaveAttribute(
    "aria-label",
    "Log measurement",
  )
})

test("entry on a date with nothing cached opens blank offline and queues the save", async ({
  page,
}) => {
  const state = await mockApi(page)
  const net = await simulateNetwork(page)

  net.offline = true
  await openEntry(page, "2026-06-10")

  await expect(page.locator("[data-slot=may-already-exist]")).toBeVisible()
  await expect(field(page, "Weight")).toHaveValue("")

  await field(page, "Weight").pressSequentially("725")
  await page.getByRole("button", { name: "Save" }).click()

  await expect(
    page.locator("[data-slot=toast]").getByText(/saved on this device/),
  ).toBeVisible()
  expect(state.puts).toEqual([])
})

/** Queues an offline save of `2026-06-10`, then lets the next sync meet an expired session; returns the switch that signs back in. */
async function queueSaveThenExpireSession(page: Page) {
  const net = await simulateNetwork(page)
  const session = { expired: false }

  await page.route("**/api/**", (route) =>
    session.expired
      ? json(route, new UnauthorizedError().toJSON(), 401)
      : route.fallback(),
  )
  await openEntry(page, "2026-06-10")
  net.offline = true
  await field(page, "Weight").pressSequentially("725")
  await page.getByRole("button", { name: "Save" }).click()
  await expect(page.locator("[data-slot=sync-strip]")).toContainText("1 change")

  session.expired = true
  net.offline = false
  await page.evaluate(() => window.dispatchEvent(new Event("online")))

  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible()
  await expect(
    page.getByText("1 change made offline will sync after you sign in."),
  ).toBeVisible()

  return session
}

test("a 401 during sync keeps the queued change, and signing in again as the same user sends it", async ({
  page,
}) => {
  const state = await mockApi(page)
  const session = await queueSaveThenExpireSession(page)

  expect(state.puts).toEqual([])

  session.expired = false
  await page.reload()

  await expect.poll(() => state.puts.length).toBe(1)
  expect(state.puts[0]).toMatchObject({
    body: { weightKg: 72.5 },
    date: "2026-06-10",
  })
})

test("signing in as another user after a 401 discards the queued change", async ({
  page,
}) => {
  const state = await mockApi(page)
  const session = await queueSaveThenExpireSession(page)

  await page.route("**/api/auth/session", (route) =>
    json(route, {
      user: { ...signedInSession.user, id: "another-user", language: "en" },
    }),
  )
  session.expired = false
  await page.reload()

  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible()
  // The restored first user shows its change until the server names the new one; then the strip closes.
  await expect(page.locator("[data-slot=sync-strip]")).toHaveAttribute(
    "aria-hidden",
    "true",
  )
  await page.waitForTimeout(1000)
  expect(state.puts).toEqual([])
})

test("signing out with a change still queued asks first, then leaves nothing queued", async ({
  page,
}) => {
  await mockApi(page)
  const net = await simulateNetwork(page)

  await page.route("**/api/auth/logout", (route) => json(route, { ok: true }))
  await openEntry(page, "2026-06-10")
  net.offline = true
  await field(page, "Weight").pressSequentially("725")
  await page.getByRole("button", { name: "Save" }).click()
  await expect(page.locator("[data-slot=sync-strip]")).toContainText("1 change")

  // Back online, but the server keeps failing, so the change stays queued.
  await page.route("**/api/measurements/by-date/*", (route) =>
    json(route, { message: "Unavailable" }, 503),
  )
  net.offline = false
  await page.getByRole("link", { name: "Settings" }).click()
  await page.getByRole("button", { name: "Log out" }).click()

  const dialog = page.getByRole("alertdialog", { name: "Log out of Weekilo" })

  await expect(dialog).toContainText(
    "1 change has not synced yet and will be lost.",
  )
  await dialog.getByRole("button", { name: "Log out", exact: true }).click()

  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible()
  await expect(page.getByText(/will sync after you sign in/)).toHaveCount(0)
})

/** Everything the page's IndexedDB databases hold, as text. */
function deviceData(page: Page) {
  return page.evaluate(async () => {
    const done = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
    const found: unknown[] = []

    for (const { name } of await indexedDB.databases()) {
      const db = await done(indexedDB.open(name!))

      for (const store of db.objectStoreNames) {
        found.push(
          ...(await done(
            db.transaction(store).objectStore(store).getAll() as IDBRequest<
              unknown[]
            >,
          )),
        )
      }

      db.close()
    }

    return JSON.stringify(found)
  })
}

test("deleting the account leaves none of its data on the device", async ({
  page,
}) => {
  await mockApi(page)
  const net = await simulateNetwork(page)

  await page.route("**/api/me", (route) => json(route, { ok: true }))
  await openEntry(page, "2026-06-10")
  net.offline = true
  await field(page, "Weight").pressSequentially("725")
  await page.getByRole("button", { name: "Save" }).click()
  await expect(page.locator("[data-slot=sync-strip]")).toContainText("1 change")
  await expect
    .poll(() => deviceData(page))
    .toContain(signedInSession.user.email)
  expect(await deviceData(page)).toContain('"weightKg":72.5')

  // Back online, but the server keeps failing, so the change stays queued.
  await page.route("**/api/measurements/by-date/*", (route) =>
    json(route, { message: "Unavailable" }, 503),
  )
  net.offline = false
  await page.getByRole("link", { name: "Settings" }).click()
  await page.getByRole("link", { name: "Delete account" }).click()
  await page.getByRole("button", { name: "Delete account" }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Delete account" })
    .click()

  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible()
  // The cache is written to the device a moment after it changes.
  await page.waitForTimeout(1500)

  const left = await deviceData(page)

  expect(left).not.toContain(signedInSession.user.email)
  expect(left).not.toContain("weightKg")
})

test("cancel on a deep link goes to Home", async ({ page }) => {
  await mockApi(page)
  await openEntry(page, "2026-06-10")
  await page.getByRole("button", { name: "Cancel" }).click()

  await expect(page).toHaveURL("/")
})

test("cancel with changes asks before discarding", async ({ page }) => {
  await mockApi(page)
  await page.goto("/history")
  await page.getByRole("link", { name: "Log measurement" }).click()
  await expectEntryLoaded(page)
  await field(page, "Weight").pressSequentially("725")

  const cancel = page.getByRole("button", { name: "Cancel" })

  await cancel.click()

  const dialog = page.getByRole("alertdialog", {
    name: "Discard changes?",
  })

  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText(
    "The values entered in this measurement will be lost.",
  )
  await expect(
    dialog.getByRole("button", { name: "Keep editing" }),
  ).toBeFocused()

  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(/\/entry/)
  await expect(field(page, "Weight")).toHaveValue("72.5")
  await expect(cancel).toBeFocused()

  await cancel.click()
  await dialog.getByRole("button", { name: "Discard" }).click()
  await expect(page).toHaveURL("/history")
})

/** Opens Entry with a screen behind and another ahead of it in browser history: Settings subscreens are the ones that push. */
async function openEntryAmidHistory(page: Page) {
  await page.goto("/settings/fields")
  await page.getByRole("link", { name: "Back" }).click()
  await expect(page).toHaveURL("/settings")
  await page.getByRole("link", { name: /^Reminders/ }).click()
  await expect(page).toHaveURL("/settings/reminders")
  await goInHistory(page, "back")
  await expect(page).toHaveURL("/settings")
  await centralButton(page).click()
  await expectEntryLoaded(page)
}

const goInHistory = (page: Page, direction: "back" | "forward") =>
  page.evaluate((method) => history[method](), direction)

for (const { destination, direction } of [
  { destination: "/settings/fields", direction: "back" },
  { destination: "/settings/reminders", direction: "forward" },
] as const) {
  test(`going ${direction} in browser history with changes asks before discarding`, async ({
    page,
  }) => {
    await mockApi(page)
    await openEntryAmidHistory(page)
    await field(page, "Weight").pressSequentially("725")
    await goInHistory(page, direction)

    const dialog = page.getByRole("alertdialog", { name: "Discard changes?" })

    await dialog.getByRole("button", { name: "Keep editing" }).click()
    await expect(dialog).toBeHidden()
    await expect(page).toHaveURL(/\/entry/)
    await expect(field(page, "Weight")).toHaveValue("72.5")

    // Asks again, so staying didn't use up the check.
    await goInHistory(page, direction)
    await dialog.getByRole("button", { name: "Discard" }).click()
    await expect(page).toHaveURL(destination)
    await expect(dialog).toHaveCount(0)
  })
}

test("going back in browser history without changes leaves at once", async ({
  page,
}) => {
  await mockApi(page)
  await openEntryAmidHistory(page)
  await goInHistory(page, "back")

  await expect(page).toHaveURL("/settings/fields")
  await expect(page.getByRole("alertdialog")).toHaveCount(0)
})

test("going back after a failed save still asks before discarding", async ({
  page,
}) => {
  await mockApi(page, { failPut: true })
  await openEntryAmidHistory(page)
  await field(page, "Weight").pressSequentially("725")
  await page.getByRole("button", { name: "Save" }).click()
  await expect(page.getByRole("button", { name: "Save" })).toBeEnabled()
  await goInHistory(page, "back")

  await expect(
    page.getByRole("alertdialog", { name: "Discard changes?" }),
  ).toBeVisible()
  await expect(page).toHaveURL(/\/entry/)
})

test("going back while a save runs asks first, and a refused save keeps the values", async ({
  page,
}) => {
  await mockApi(page, { failPut: true, putDelayMs: 1000 })
  await openEntryAmidHistory(page)
  await field(page, "Weight").pressSequentially("725")
  await page.getByRole("button", { name: "Save" }).click()
  await goInHistory(page, "back")

  const dialog = page.getByRole("alertdialog", { name: "Discard changes?" })

  await dialog.getByRole("button", { name: "Keep editing" }).click()
  await expect(page.getByRole("alert")).toContainText(
    "Could not save the measurement.",
  )
  await expect(page).toHaveURL(/\/entry/)
  await expect(field(page, "Weight")).toHaveValue("72.5")
})

test("a save that fails after the user left still says so", async ({
  page,
}) => {
  await mockApi(page, { failPut: true, putDelayMs: 1000 })
  await openEntryAmidHistory(page)
  await field(page, "Weight").pressSequentially("725")
  await page.getByRole("button", { name: "Save" }).click()
  await goInHistory(page, "back")
  await page
    .getByRole("alertdialog", { name: "Discard changes?" })
    .getByRole("button", { name: "Discard" })
    .click()
  await expect(page).toHaveURL("/settings/fields")

  await expect(page.getByRole("alert")).toContainText(
    "Could not save the measurement.",
  )
})

test("a save that ends while the discard dialog is open leaves as usual", async ({
  page,
}) => {
  await mockApi(page, { putDelayMs: 1000 })
  await openEntryAmidHistory(page)
  await field(page, "Weight").pressSequentially("725")
  await page.getByRole("button", { name: "Save" }).click()
  await goInHistory(page, "back")

  const dialog = page.getByRole("alertdialog", { name: "Discard changes?" })

  await expect(dialog).toBeVisible()
  await expect(page).toHaveURL("/")
  await expect(dialog).toHaveCount(0)
})

test("the date can't change while a save runs", async ({ page }) => {
  await mockApi(page, { failPut: true, putDelayMs: 1000 })
  await openEntry(page, "2026-06-10")
  await field(page, "Weight").pressSequentially("725")
  await page.getByRole("button", { name: "Save" }).click()

  const dateControls = [
    page.getByRole("button", { name: "Previous day" }),
    page.getByRole("button", { name: "Next day" }),
    page.locator("header [aria-haspopup=dialog]"),
  ]

  for (const control of dateControls) {
    await expect(control).toBeDisabled()
  }

  await expect(page.getByRole("alert")).toBeVisible()

  for (const control of dateControls) {
    await expect(control).toBeEnabled()
  }
})

test("a delete that fails after the user left still says so", async ({
  page,
}) => {
  await mockApi(page, { records: [createMeasurement({ date: getToday() })] })
  await page.route("**/api/measurements/*", async (route) => {
    if (route.request().method() !== "DELETE") {
      return route.fallback()
    }

    await new Promise((resolve) => setTimeout(resolve, 1000))

    return json(route, { message: "Unavailable" }, 503)
  })
  await openEntryAmidHistory(page)
  await page.getByRole("button", { name: "Delete measurement" }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Delete" })
    .click()
  await goInHistory(page, "back")
  await expect(page).toHaveURL("/settings/fields")
  await expect(page.getByRole("alert")).toHaveCount(0)

  await expect(page.getByRole("alert")).toBeVisible()
})

test("deleting a record with unsaved changes leaves without asking to discard", async ({
  page,
}) => {
  const api = await mockApi(page, { records: [existingMeasurement] })

  await openEntry(page, EXISTING_DATE)
  await paste(page, "Weight", "72.5")
  await page.getByRole("button", { name: "Delete measurement" }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Delete" })
    .click()

  await expect(page).toHaveURL("/")
  await expect(page.getByRole("alertdialog")).toHaveCount(0)
  expect(api.deletedIds).toHaveLength(1)
})

test("changing the date with changes asks first, without changes loads the date", async ({
  page,
}) => {
  // June 2026 is the current month, so the sheet shows the dates under test.
  await page.clock.setFixedTime(new Date(2026, 5, 12, 12))
  await mockApi(page, { records: [existingMeasurement] })
  await openEntry(page, EXISTING_DATE)
  await expect(page.getByText("Editing", { exact: true })).toBeVisible()

  // Without changes the previous day loads immediately.
  await page.getByRole("button", { name: "Previous day" }).click()
  await expect(page).toHaveURL(`/entry?date=${PREVIOUS_DATE}`)
  await expect(page.getByText("New measurement", { exact: true })).toBeVisible()
  await expect(field(page, "Weight")).toHaveValue("")

  // With changes the dialog asks, and keeping the edit leaves the date alone.
  await field(page, "Weight").pressSequentially("725")
  await page.getByRole("button", { name: "Next day" }).click()

  const dialog = page.getByRole("alertdialog", {
    name: "Discard changes?",
  })

  await expect(dialog).toBeVisible()
  await dialog.getByRole("button", { name: "Keep editing" }).click()
  await expect(page).toHaveURL(`/entry?date=${PREVIOUS_DATE}`)
  await expect(field(page, "Weight")).toHaveValue("72.5")

  await page.getByRole("button", { name: "Next day" }).click()
  await dialog.getByRole("button", { name: "Discard" }).click()
  await expect(page).toHaveURL(`/entry?date=${EXISTING_DATE}`)
  await expect(page.getByText("Editing", { exact: true })).toBeVisible()
  await expect(field(page, "Weight")).toHaveValue("72.0")
})

/** Makes every by-date lookup from now on take long, so only cached data can render quickly. */
async function slowDownLookups(page: Page) {
  await page.route("**/api/measurements/by-date/*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 3000))
    await route.fallback()
  })
}

test("moving to the previous day shows its prefetched values without loading", async ({
  page,
}) => {
  await mockApi(page, { records: [existingMeasurement, previousMeasurement] })

  const prefetched = Promise.all([
    page.waitForResponse((response) =>
      response.url().endsWith(`/by-date/${PREVIOUS_DATE}`),
    ),
    page.waitForResponse((response) =>
      response.url().includes("to=2026-06-08"),
    ),
  ])

  await openEntry(page, EXISTING_DATE)
  await expect(page.getByText("Editing", { exact: true })).toBeVisible()
  await prefetched
  await slowDownLookups(page)

  await page.getByRole("button", { name: "Previous day" }).click()
  await expect(page).toHaveURL(`/entry?date=${PREVIOUS_DATE}`)
  await expect(page.getByText("Editing", { exact: true })).toBeVisible({
    timeout: 500,
  })
  await expect(field(page, "Weight")).toHaveValue("72.6")
  await expect(page.getByText("Loading")).toHaveCount(0)
})

test("returning to a visited day shows its values immediately", async ({
  page,
}) => {
  await mockApi(page, { records: [existingMeasurement] })
  await openEntry(page, EXISTING_DATE)
  await expect(page.getByText("Editing", { exact: true })).toBeVisible()

  await page.getByRole("button", { name: "Previous day" }).click()
  await page.getByRole("button", { name: "Previous day" }).click()
  await expect(page).toHaveURL("/entry?date=2026-06-08")
  await expect(page.getByText("New measurement", { exact: true })).toBeVisible()
  await slowDownLookups(page)

  await page.getByRole("button", { name: "Next day" }).click()
  await page.getByRole("button", { name: "Next day" }).click()
  await expect(page).toHaveURL(`/entry?date=${EXISTING_DATE}`)
  await expect(page.getByText("Editing", { exact: true })).toBeVisible({
    timeout: 500,
  })
  await expect(field(page, "Weight")).toHaveValue("72.0")
  await expect(page.getByText("Loading")).toHaveCount(0)
})

test("the mode badge sits in the header and follows the loading and edit states", async ({
  page,
}) => {
  await mockApi(page, { lookupDelayMs: 600, records: [existingMeasurement] })
  await page.goto(`/entry?date=${EXISTING_DATE}`)

  const header = page.locator("header")

  await expect(header.getByText("Loading")).toBeVisible()
  await expect(header.locator('[data-slot="spinner"]')).toBeVisible()
  await expect(header.locator('[data-slot="spinner"]')).toHaveAttribute(
    "aria-hidden",
    "true",
  )
  const loadingHeight = (await header.boundingBox())?.height

  await expect(header.getByText("Editing", { exact: true })).toBeVisible()
  await expect(header.getByRole("button", { name: "Cancel" })).toBeVisible()
  const editHeight = (await header.boundingBox())?.height

  await page.getByRole("button", { name: "Previous day" }).click()
  await expect(
    header.getByText("New measurement", { exact: true }),
  ).toBeVisible()
  const createHeight = (await header.boundingBox())?.height

  expect(loadingHeight).toBeGreaterThan(0)
  expect(editHeight).toBe(loadingHeight)
  expect(createHeight).toBe(loadingHeight)
})

test("the header shows an Offline badge beside the mode badge while offline", async ({
  context,
  page,
}) => {
  await mockApi(page, { records: [existingMeasurement] })
  await page.goto(`/entry?date=${EXISTING_DATE}`)

  const header = page.locator("header")

  await expect(header.getByText("Editing", { exact: true })).toBeVisible()
  // The Offline badge is the icon alone: an extra status beside the mode badge.
  await expect(header.getByRole("status")).toHaveCount(1)

  await context.setOffline(true)

  await expect(header.getByRole("status")).toHaveCount(2)
  await expect(header.getByText("Editing", { exact: true })).toBeVisible()
})

test("a failed lookup shows the error without a badge and retries", async ({
  page,
}) => {
  await mockApi(page, { records: [existingMeasurement] })

  const fail = (route: Route) =>
    json(route, { message: "Falha no servidor." }, 500)

  await page.route("**/api/measurements/by-date/*", fail)
  await page.goto(`/entry?date=${EXISTING_DATE}`)

  await expect(page.getByRole("alert")).toBeVisible()
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible()
  await expect(page.locator("header").getByRole("status")).toHaveCount(0)

  await page.unroute("**/api/measurements/by-date/*", fail)
  await page.getByRole("button", { name: "Try again" }).click()

  await expect(
    page.locator("header").getByText("Editing", { exact: true }),
  ).toBeVisible()
  await expect(page.getByRole("alert")).toHaveCount(0)
})

test("the next-day arrow is disabled today and future dates fall back to today", async ({
  page,
}) => {
  await mockApi(page)
  await openEntry(page, "2999-01-01")

  await expect(page.getByRole("button", { name: "Next day" })).toBeDisabled()
  await expect(
    page.getByRole("button", { name: /^Measurement date/ }),
  ).toBeVisible()
  await expect(page.getByText("New measurement", { exact: true })).toBeVisible()

  await page.getByRole("button", { name: "Previous day" }).click()
  await expect(page.getByRole("button", { name: "Next day" })).toBeEnabled()
})

test("deletes an existing measurement after confirming", async ({ page }) => {
  const state = await mockApi(page, { records: [existingMeasurement] })

  await openEntry(page, EXISTING_DATE)

  const open = page.getByRole("button", { name: "Delete measurement" })

  await open.click()

  const dialog = page.getByRole("alertdialog")

  await expect(dialog).toContainText("Delete measurement from 06/10?")
  await expect(dialog).toContainText("06/10")
  await expect(dialog).toContainText(
    "This measurement will be removed from the history.",
  )
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused()

  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(open).toBeFocused()
  expect(state.deletedIds).toEqual([])

  await open.click()
  await dialog.getByRole("button", { name: "Delete" }).click()

  await expect(page).toHaveURL("/")
  await expect(
    page.locator('[data-slot="toast-region"]').getByRole("status"),
  ).toHaveText("Measurement from 06/10 deleted")
  expect(state.deletedIds).toEqual([`measurement-${EXISTING_DATE}`])
})

test("the document scrolls, the header stays pinned and Delete measurement clears the footer", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockApi(page, { records: [existingMeasurement] })
  await openEntry(page, EXISTING_DATE)
  await expect(page.getByLabel("Weight")).toHaveValue("72.0")

  const canScroll = await page.evaluate(
    () => (document.scrollingElement?.scrollHeight ?? 0) > window.innerHeight,
  )

  expect(canScroll).toBe(true)

  // The optional fields open with an animation, so the bottom keeps moving until they settle.
  await expect(async () => {
    await page.evaluate(() =>
      window.scrollTo(0, document.scrollingElement?.scrollHeight ?? 0),
    )

    const scrollY = await page.evaluate(() => window.scrollY)

    expect(scrollY).toBeGreaterThan(0)

    const header = await page.getByRole("banner").boundingBox()
    const footer = await page.getByRole("contentinfo").boundingBox()
    const remove = await page
      .getByRole("button", { name: "Delete measurement" })
      .boundingBox()

    expect(header?.y).toBe(0)
    expect(footer).not.toBeNull()
    expect(remove).not.toBeNull()
    expect((remove?.y ?? 0) + (remove?.height ?? 0)).toBeLessThanOrEqual(
      footer?.y ?? 0,
    )
  }).toPass({ timeout: 5_000 })
})

async function openDateSheet(page: Page) {
  await page.getByRole("button", { name: /^Measurement date/ }).click()
  await expect(
    page.getByRole("dialog", { name: "Choose a date" }),
  ).toBeVisible()
}

test("focus advances from an empty form through the whole chain", async ({
  page,
}) => {
  await mockApi(page)
  await openEntry(page, "2026-06-10")

  await field(page, "Weight").focus()
  await page.keyboard.type("1024")
  await expect(field(page, "Body fat")).toBeFocused()
  await page.keyboard.type("253")
  await expect(field(page, "Muscle")).toBeFocused()
  await page.keyboard.type("401")
  await expect(field(page, "Metabolism")).toBeFocused()
  await page.keyboard.type("1700")
  await expect(field(page, "Waist")).toBeFocused()
  await page.keyboard.type("8455")
  await expect(field(page, "Sleep")).toBeFocused()
  await page.keyboard.type("750")
  await expect(field(page, "Sleep")).toBeFocused()
  await expect(field(page, "Sleep")).toHaveValue("75.0")
})

test("Update stays disabled until a field differs from the stored record", async ({
  page,
}) => {
  await mockApi(page, { records: [existingMeasurement] })
  await openEntry(page, EXISTING_DATE)

  const update = page.getByRole("button", { name: "Update" })

  await expect(field(page, "Weight")).toHaveValue("72.0")
  await expect(update).toBeDisabled()

  // Retyping the stored 80,5 (3 digits, below the cap) restores the digits without advancing focus.
  await clearField(page, "Waist")
  await expect(update).toBeEnabled()
  await field(page, "Waist").pressSequentially("805")
  await expect(update).toBeDisabled()

  await page.getByRole("radio", { name: "5" }).click()
  await expect(update).toBeEnabled()
  await page.getByRole("radio", { name: "4" }).click()
  await expect(update).toBeDisabled()

  await page.getByLabel("Notes").fill("Em jejum.")
  await expect(update).toBeEnabled()
  await page.getByLabel("Notes").fill("Em jejum")
  await expect(update).toBeDisabled()
})

test("Save on a new day stays enabled and asks for the weight", async ({
  page,
}) => {
  await mockApi(page)
  await openEntry(page, "2026-06-10")

  const save = page.getByRole("button", { name: "Save" })

  await expect(save).toBeEnabled()
  await save.click()
  await expect(page.getByText("Enter your weight.")).toBeVisible()
})

test("typing into a stored full field changes nothing and keeps focus", async ({
  page,
}) => {
  await mockApi(page, { records: [existingMeasurement] })
  await openEntry(page, EXISTING_DATE)

  await field(page, "Metabolism").pressSequentially("5")
  await expect(field(page, "Metabolism")).toHaveValue("1700")
  await expect(field(page, "Metabolism")).toBeFocused()
})

test("the date button names its action and the caret opens the calendar", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(2026, 5, 12, 12))
  await mockApi(page, { records: [existingMeasurement] })
  await openEntry(page, EXISTING_DATE)

  const dateButton = page.getByRole("button", {
    name: "Measurement date, Wed, Jun 10, open calendar",
  })

  await expect(dateButton).toBeVisible()
  await dateButton.locator("svg").click()
  await expect(
    page.getByRole("dialog", { name: "Choose a date" }),
  ).toBeVisible()
})

test("the date sheet marks recorded days and disables future ones", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(2026, 5, 12, 12))
  await mockApi(page, { records: [existingMeasurement, previousMeasurement] })
  await openEntry(page, EXISTING_DATE)
  await openDateSheet(page)

  await expect(
    page.getByRole("button", { name: /June 10th, 2026.*, has a measurement$/ }),
  ).toBeVisible()
  await expect(
    page.getByRole("button", { name: /June 9th, 2026.*, has a measurement$/ }),
  ).toBeVisible()
  await expect(
    page.getByRole("button", { name: /June 11th, 2026/ }),
  ).not.toHaveAccessibleName(/has a measurement/)
  await expect(
    page.getByRole("button", { name: /June 13th, 2026/ }),
  ).toBeDisabled()
  await expect(
    page.getByRole("button", { name: "Go to the next month" }),
  ).toHaveAttribute("aria-disabled", "true")
})

test("choosing a day in the date sheet closes it and loads that date", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(2026, 5, 12, 12))
  await mockApi(page, { records: [existingMeasurement, previousMeasurement] })
  await openEntry(page, EXISTING_DATE)
  await openDateSheet(page)
  await page.getByRole("button", { name: /June 9th, 2026/ }).click()

  await expect(page.getByRole("dialog", { name: "Choose a date" })).toHaveCount(
    0,
  )
  await expect(page).toHaveURL(`/entry?date=${PREVIOUS_DATE}`)
  await expect(page.getByText("Editing", { exact: true })).toBeVisible()
})

test("choosing a day in the date sheet with unsaved changes asks to discard", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(2026, 5, 12, 12))
  await mockApi(page, { records: [existingMeasurement, previousMeasurement] })
  await openEntry(page, EXISTING_DATE)
  await expect(field(page, "Weight")).toHaveValue("72.0")
  await paste(page, "Weight", "72.5")
  await openDateSheet(page)
  await page.getByRole("button", { name: /June 9th, 2026/ }).click()

  const dialog = page.getByRole("alertdialog", {
    name: "Discard changes?",
  })

  await expect(dialog).toBeVisible()
  await expect(page).toHaveURL(`/entry?date=${EXISTING_DATE}`)
  await dialog.getByRole("button", { name: "Discard" }).click()
  await expect(page).toHaveURL(`/entry?date=${PREVIOUS_DATE}`)
})

const centralButton = (page: Page) =>
  page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link")
    .nth(2)

test("the central button registers while today's lookup is pending", async ({
  page,
}) => {
  await mockApi(page, {
    lookupDelayMs: 500,
    records: [createMeasurement({ date: getToday() })],
  })
  await page.goto("/")

  await expect(centralButton(page)).toHaveAttribute(
    "aria-label",
    "Log measurement",
  )
  await expect(centralButton(page)).toHaveAttribute(
    "aria-label",
    "Edit today's measurement",
  )
})

test("the central button follows creating and deleting today's record", async ({
  page,
}) => {
  await mockApi(page, { records: [previousMeasurement] })
  await page.goto("/")
  await expect(centralButton(page)).toHaveAttribute(
    "aria-label",
    "Log measurement",
  )

  await centralButton(page).click()
  await expectEntryLoaded(page)
  await field(page, "Weight").pressSequentially("724")
  await page.getByRole("button", { name: "Save" }).click()
  await expect(page).toHaveURL("/")
  await expect(centralButton(page)).toHaveAttribute(
    "aria-label",
    "Edit today's measurement",
  )

  await centralButton(page).click()
  await expectEntryLoaded(page)
  await page.getByRole("button", { name: "Delete measurement" }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Delete" })
    .click()
  await expect(page).toHaveURL("/")
  await expect(centralButton(page)).toHaveAttribute(
    "aria-label",
    "Log measurement",
  )
})

test("a section with every field hidden is not rendered, and Notas follows", async ({
  page,
}) => {
  await mockApi(page, { measurementFields: [] })
  await openEntry(page, "2026-06-10")

  await expect(field(page, "Weight")).toBeVisible()
  await expect(page.getByRole("heading", { name: "Scale" })).toBeVisible()
  for (const heading of ["Measurements", "How you are", "Notes"]) {
    await expect(page.getByRole("heading", { name: heading })).toHaveCount(0)
  }
})

test("a record with a value in a hidden field shows it filled and saves it", async ({
  page,
}) => {
  const state = await mockApi(page, {
    measurementFields: [],
    records: [existingMeasurement],
  })

  await openEntry(page, EXISTING_DATE)

  await expect(field(page, "Body fat")).toHaveValue("20.0")
  await expect(field(page, "Muscle")).toHaveValue("40.0")
  await expect(field(page, "Waist")).toHaveValue("80.5")
  await expect(page.getByLabel("Notes")).toHaveValue("Em jejum")

  const calculated = page.getByRole("group", {
    name: "Calculated values, read-only",
  })

  await expect(calculated).toContainText("14.4kg")

  await clearField(page, "Weight")
  await field(page, "Weight").pressSequentially("731")
  await page.getByRole("button", { name: "Update" }).click()

  await expect(page).toHaveURL("/")
  expect(state.puts[0].body).toEqual({
    alcohol: null,
    bodyFatPercentage: 20,
    disposition: 4,
    energy: null,
    musclePercentage: 40,
    notes: "Em jejum",
    offProtocol: null,
    restingMetabolismKcal: 1700,
    sick: null,
    jointPain: {},
    sleepHours: 7.5,
    waistCm: 80.5,
    weightKg: 73.1,
  })
})

test("focus skips hidden fields", async ({ page }) => {
  await mockApi(page, {
    measurementFields: ["restingMetabolismKcal", "sleepHours"],
  })
  await openEntry(page, "2026-06-10")

  await field(page, "Weight").focus()
  await page.keyboard.type("1024")
  await expect(field(page, "Metabolism")).toBeFocused()
  await page.keyboard.type("1700")
  await expect(field(page, "Sleep")).toBeFocused()
  await page.keyboard.type("750")
  await expect(field(page, "Sleep")).toBeFocused()
})

test("turning Body fat off in Settings removes it from Entry, and on brings it back", async ({
  page,
}) => {
  await mockApi(page)
  await page.route("**/api/tokens", (route) => json(route, { items: [] }))

  const bodyFatSwitch = page
    .getByRole("region", { name: "Entry fields" })
    .getByRole("switch", { name: "Body fat" })

  await page.goto("/settings/fields")
  await bodyFatSwitch.click()
  await expect(bodyFatSwitch).not.toBeChecked()

  await openEntry(page, "2026-06-10")
  await expect(field(page, "Weight")).toBeVisible()
  await expect(field(page, "Body fat")).toHaveCount(0)

  await page.goto("/settings/fields")
  await expect(bodyFatSwitch).not.toBeChecked()
  await bodyFatSwitch.click()
  await expect(bodyFatSwitch).toBeChecked()

  await openEntry(page, "2026-06-10")
  await expect(field(page, "Body fat")).toBeVisible()
})

test("the body-state fields are hidden until enabled", async ({ page }) => {
  await mockApi(page)
  await openEntry(page, "2026-06-10")

  await expect(field(page, "Weight")).toBeVisible()
  await expect(page.getByRole("heading", { name: "How you are" })).toBeVisible()
  for (const name of ["Energy", "Alcohol"]) {
    await expect(page.getByRole("radiogroup", { name })).toHaveCount(0)
  }
  await expect(page.getByRole("heading", { name: "Context" })).toHaveCount(0)
  await expect(page.getByLabel("Off-protocol weigh-in")).toHaveCount(0)
  await expect(page.getByLabel("Sick / with symptoms")).toHaveCount(0)
})

test("a record sets every body-state field, with captions, and saves them", async ({
  page,
}) => {
  const state = await mockApi(page, {
    measurementFields: [
      "disposition",
      "energy",
      "alcohol",
      "offProtocol",
      "sick",
    ],
  })

  await openEntry(page, "2026-06-10")
  await field(page, "Weight").pressSequentially("731")

  await expect(page.getByText("right now, on waking")).toBeVisible()
  await expect(page.getByText("yesterday, through the day")).toBeVisible()
  await expect(
    page.getByText(
      "another time, after eating/drinking/exercising or another scale",
    ),
  ).toBeVisible()
  await expect(
    page.getByText(
      "yesterday; 1 drink = a can of beer, a glass of wine or a shot of spirits",
    ),
  ).toBeVisible()
  for (const label of ["No energy", "Energetic"]) {
    await expect(page.getByText(label)).toBeVisible()
  }

  await page
    .getByRole("radiogroup", { name: "Energy" })
    .getByRole("radio", { name: "2" })
    .click()
  await page
    .getByRole("radiogroup", { name: "Alcohol" })
    .getByRole("radio", { name: /Moderate/ })
    .click()
  await page.getByLabel("Off-protocol weigh-in").click()
  await page.getByLabel("Sick / with symptoms").click()
  await page.getByRole("button", { name: "Save" }).click()

  await expect(page).toHaveURL("/")
  expect(state.puts[0].body).toMatchObject({
    alcohol: 2,
    energy: 2,
    offProtocol: true,
    sick: true,
    weightKg: 73.1,
  })
})

test("the Contexto section sits between Como você está and Notas", async ({
  page,
}) => {
  await mockApi(page, { measurementFields: ["disposition", "sick", "notes"] })
  await openEntry(page, "2026-06-10")

  const headings = await page
    .getByRole("heading", { level: 2 })
    .allTextContents()

  expect(headings.slice(-3)).toEqual(["How you are", "Context", "Notes"])
  await expect(page.getByLabel("Off-protocol weigh-in")).toHaveCount(0)
})

test("tapping the selected body-state segment clears it", async ({ page }) => {
  const state = await mockApi(page, { measurementFields: ["alcohol"] })

  await openEntry(page, "2026-06-10")
  await field(page, "Weight").pressSequentially("731")

  const zero = page
    .getByRole("radiogroup", { name: "Alcohol" })
    .getByRole("radio", { name: /None/ })

  await zero.click()
  await expect(zero).toHaveAttribute("aria-checked", "true")
  await zero.click()
  await expect(zero).toHaveAttribute("aria-checked", "false")
  await page.getByRole("button", { name: "Save" }).click()

  await expect(page).toHaveURL("/")
  expect(state.puts[0].body).toMatchObject({ alcohol: null })
})

test("unchecking a flag sends null for it", async ({ page }) => {
  const state = await mockApi(page, {
    measurementFields: ["sick"],
    records: [createMeasurement({ date: EXISTING_DATE, sick: true })],
  })

  await openEntry(page, EXISTING_DATE)

  const sick = page.getByLabel("Sick / with symptoms")

  await expect(sick).toBeChecked()
  await sick.click()
  await page.getByRole("button", { name: "Update" }).click()

  await expect(page).toHaveURL("/")
  expect(state.puts[0].body).toMatchObject({ sick: null })
})

test("the previous day's body-state values show as hints", async ({ page }) => {
  await mockApi(page, {
    measurementFields: ["energy", "alcohol"],
    records: [
      createMeasurement({ alcohol: 1, date: PREVIOUS_DATE, energy: 5 }),
    ],
  })

  await openEntry(page, EXISTING_DATE)

  await expect(page.getByText("previous: 5")).toBeVisible()
  await expect(page.getByText("previous: A little")).toBeVisible()
})

test("Álcool's four two-line segments fit a 390 px screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockApi(page, { measurementFields: ["alcohol"] })
  await openEntry(page, "2026-06-10")

  const group = page.getByRole("radiogroup", { name: "Alcohol" })
  const groupBox = await group.boundingBox()

  for (const radio of await group.getByRole("radio").all()) {
    const box = await radio.boundingBox()

    expect(box && groupBox && box.x >= groupBox.x - 1).toBe(true)
    expect(
      box && groupBox && box.x + box.width <= groupBox.x + groupBox.width + 1,
    ).toBe(true)
    expect(
      await radio.evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true)
  }
})

const jointScale = (page: Page, name: string) =>
  page.getByRole("radiogroup", { name })
const jointPicker = (page: Page) =>
  page.getByRole("button", { name: "Choose joints" })

/** Opens the joint sheet, toggles each joint and closes it. */
async function toggleJoints(page: Page, names: string[]) {
  await jointPicker(page).click()

  const sheet = page.getByRole("dialog", { name: "Painful joints" })

  for (const name of names) {
    await sheet.getByRole("checkbox", { name }).click()
  }

  await sheet.getByRole("button", { name: "Done" }).click()
  await expect(sheet).toHaveCount(0)
}

test("Joint pain is hidden by default and shows with no joint picked when enabled", async ({
  page,
}) => {
  await mockApi(page)
  await openEntry(page, "2026-06-10")

  await expect(page.getByText("Joint pain")).toHaveCount(0)

  await mockApi(page, { measurementFields: ["jointPain"] })
  await openEntry(page, "2026-06-11")

  await expect(page.getByText("How you are")).toBeVisible()
  await expect(page.getByText("Joint pain")).toBeVisible()
  await expect(jointPicker(page)).toHaveText("Add")
  await expect(page.getByRole("radiogroup")).toHaveCount(0)
})

test("picked joints get a 1 to 5 scale each, saved together", async ({
  page,
}) => {
  const state = await mockApi(page, {
    measurementFields: ["jointPain"],
    records: [
      createMeasurement({ date: PREVIOUS_DATE, jointPain: { kneeRight: 3 } }),
    ],
  })

  await openEntry(page, "2026-06-10")
  await toggleJoints(page, ["Right knee", "Left shoulder"])

  const knee = jointScale(page, "Right knee")
  const shoulder = jointScale(page, "Left shoulder")

  await expect(jointPicker(page)).toHaveText("Edit")
  await expect(knee.getByRole("radio")).toHaveText(["1", "2", "3", "4", "5"])
  await expect(page.getByText("previous: 3")).toBeVisible()
  await expect(page.getByText("Mild")).toHaveCount(2)
  await expect(page.getByText("Severe")).toHaveCount(2)
  // Catalog order: the shoulder comes before the knee, whatever the picking order.
  expect(
    await page
      .getByRole("radiogroup")
      .evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute("aria-labelledby")),
      ),
  ).toEqual(["joint-pain-shoulderLeft-label", "joint-pain-kneeRight-label"])

  await field(page, "Weight").pressSequentially("731")
  await knee.getByRole("radio", { name: "1" }).click()
  await shoulder.getByRole("radio", { name: "4" }).click()
  await page.getByRole("button", { name: "Save" }).click()

  await expect(page).toHaveURL("/")
  expect((state.puts[0].body as { jointPain: unknown }).jointPain).toEqual({
    kneeRight: 1,
    shoulderLeft: 4,
  })
})

test("a picked joint left without a level, cleared or unpicked is not sent", async ({
  page,
}) => {
  const state = await mockApi(page, {
    measurementFields: ["jointPain"],
    records: [
      createMeasurement({
        date: EXISTING_DATE,
        jointPain: { hipLeft: 5, kneeRight: 2, neck: 1 },
      }),
    ],
  })

  await openEntry(page, EXISTING_DATE)
  await expect(page.getByRole("radiogroup")).toHaveCount(3)

  const selected = jointScale(page, "Right knee").getByRole("radio", {
    name: "2",
  })

  await expect(selected).toHaveAttribute("aria-checked", "true")
  await selected.click()
  await expect(selected).toHaveAttribute("aria-checked", "false")
  await toggleJoints(page, ["Left hip", "Right ankle"])
  await expect(jointScale(page, "Left hip")).toHaveCount(0)
  await expect(jointScale(page, "Right ankle")).toBeVisible()
  await page.getByRole("button", { name: "Update" }).click()

  await expect(page).toHaveURL("/")
  expect((state.puts[0].body as { jointPain: unknown }).jointPain).toEqual({
    neck: 1,
  })
})

for (const { language, option, entry, privacy } of [
  {
    entry: { control: "Cancelar", notes: "Notas", weight: "Peso" },
    language: "pt-BR",
    option: "Português (Brasil)",
    privacy: "Política de privacidade",
  },
  {
    entry: { control: "Día anterior", notes: "Notas", weight: "Peso" },
    language: "es",
    option: "Español",
    privacy: "Política de privacidad",
  },
]) {
  test(`switching to ${language} in Settings translates Entry and Privacy`, async ({
    page,
  }) => {
    await mockApi(page)
    await page.route("**/api/tokens", (route) => json(route, { items: [] }))
    await page.goto("/settings/preferences")
    await page
      .getByRole("region", { name: "Language & units" })
      .getByRole("button", { name: /Language/ })
      .click()
    await page.getByRole("radio", { name: option }).click()
    await expect(page.locator("html")).toHaveAttribute("lang", language)

    await openEntry(page, "2026-06-10")
    await expect(field(page, entry.weight)).toBeVisible()
    await expect(page.getByLabel(entry.notes)).toBeVisible()
    await expect(
      page.getByRole("button", { name: entry.control }),
    ).toBeVisible()

    await page.goto("/privacy")
    await expect(page.getByRole("heading", { name: privacy })).toBeVisible()
  })
}

test("fields show their metric's icon, which number and switch rows drop at 320px", async ({
  page,
}) => {
  await page.setViewportSize({ height: 800, width: 360 })
  await mockApi(page, {
    measurementFields: [
      ...signedInSession.user.measurementFields,
      "offProtocol",
      "sick",
    ],
  })
  await openEntry(page, "2026-06-10")

  const number = page.locator("[data-metric-icon=restingMetabolismKcal]")
  const scale = page.locator("[data-metric-icon=disposition]")
  const offProtocol = page.locator("[data-metric-icon=offProtocol]")
  const sick = page.locator("[data-metric-icon=sick]")

  await expect(number).toBeVisible()
  await expect(number).toHaveCSS("height", "16px")
  await expect(scale).toBeVisible()
  await expect(offProtocol).toBeVisible()
  await expect(sick).toBeVisible()

  await page.setViewportSize({ height: 800, width: 320 })

  await expect(number).toBeHidden()
  await expect(offProtocol).toBeHidden()
  await expect(sick).toBeHidden()
  await expect(scale).toBeVisible()
})
