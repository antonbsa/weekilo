import {
  expect,
  type Locator,
  type Page,
  recordNotFound,
  type Route,
  showMeasurementFields,
  signedInEnglishSession,
  test,
} from "../fixtures"
import { openEntry } from "../open-entry"
import { animationsEnd } from "../waits"
import type { Language } from "../../../contracts/auth"

const NARROW = { height: 720, width: 1023 }
const WIDE = { height: 720, width: 1024 }
/** Short enough for the dialogs with the most content to reach 5/6 of its height. */
const SHORT = { height: 480, width: 1024 }
const TODAY = "2026-11-13"

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({
    body: JSON.stringify(body),
    contentType: "application/json",
    status,
  })

async function mockApi(page: Page, language: Language = "en") {
  await page.clock.setFixedTime(new Date(2026, 10, 13, 12))
  await page.route("**/api/auth/session", (route) =>
    json(route, {
      user: {
        ...signedInEnglishSession.user,
        language,
        waterEnabled: true,
        waterStopTime: "22:00",
        waterTargetMl: 2500,
      },
    }),
  )
  await page.route("**/api/measurements/by-date/*", (route) =>
    json(route, recordNotFound, 404),
  )
  await page.route("**/api/measurements?*", (route) =>
    json(route, { items: [] }),
  )
  await page.route("**/api/water/containers", (route) =>
    json(route, {
      items: [
        { capacityMl: 250, id: "c1", isDefault: true, name: "Glass" },
        { capacityMl: 500, id: "c2", isDefault: false, name: "Bottle" },
      ],
    }),
  )
  await page.route("**/api/import/csv/preview", (route) =>
    json(route, {
      counts: { created: 0, invalid: 1, noMeasurement: 0, updated: 1 },
      ignoredColumns: [],
      invalidRows: [
        { code: "DATE_INVALID", column: "Data", row: 3, value: "32/13/2026" },
      ],
      period: { from: "2026-10-22", to: "2026-10-22" },
      updatedDates: ["2026-10-22"],
    }),
  )
}

type DialogCase = {
  /** The buttons from left to right in the wide row. */
  actions: string[]
  name: string
  /** Its width at 1023px, where the lists and the picker are bottom sheets. */
  narrowWidth: number
  open: (page: Page) => Promise<void>
  /** The buttons from top to bottom at 1023px, when the order differs. */
  stacked?: string[]
  title: string
  wideWidth: number
}

async function openImportPreview(page: Page) {
  await page.goto("/settings/data")
  await page.locator('input[type="file"][accept*="csv"]').setInputFiles({
    buffer: Buffer.from("Data,Peso\n22/10/2026,72.6\n"),
    mimeType: "text/csv",
    name: "history.csv",
  })
}

const CONTAINER_FORM: DialogCase = {
  actions: ["Delete", "Cancel", "Save"],
  name: "a form",
  narrowWidth: 340,
  open: async (page) => {
    await page.goto("/settings/water/containers")
    await page.getByRole("button", { name: /^Bottle/ }).click()
  },
  stacked: ["Cancel", "Save", "Delete"],
  title: "Edit container",
  wideWidth: 420,
}

const JOINT_PICKER: DialogCase = {
  actions: ["Done"],
  name: "the joint picker",
  narrowWidth: 430,
  open: async (page) => {
    await showMeasurementFields(page, ["jointPain"], "en")
    await openEntry(page, TODAY)
    await page.getByRole("button", { name: "Choose joints" }).click()
  },
  title: "Painful joints",
  wideWidth: 420,
}

const IMPORT_PREVIEW: DialogCase = {
  actions: ["Cancel", "Skip invalid and import"],
  name: "the import preview",
  narrowWidth: 340,
  open: openImportPreview,
  title: "Import CSV",
  wideWidth: 560,
}

const DIALOGS: DialogCase[] = [
  {
    actions: ["Close"],
    name: "a reading dialog",
    narrowWidth: 340,
    open: async (page) => {
      await page.goto("/settings/data")
      await page.getByRole("button", { name: "CSV format" }).click()
    },
    title: "CSV format",
    wideWidth: 560,
  },
  IMPORT_PREVIEW,
  {
    actions: ["Close"],
    name: "a list of the import preview",
    narrowWidth: 430,
    open: async (page) => {
      await openImportPreview(page)
      await page
        .getByRole("dialog")
        .getByRole("button", { name: /1 date/ })
        .click()
    },
    title: "Dates that will be updated",
    wideWidth: 560,
  },
  {
    actions: ["Cancel", "Log out"],
    name: "a confirmation",
    narrowWidth: 340,
    open: async (page) => {
      await page.goto("/settings")
      await page.getByRole("button", { name: "Log out" }).click()
    },
    title: "Log out of Weekilo?",
    wideWidth: 420,
  },
  CONTAINER_FORM,
  JOINT_PICKER,
]

const dialogOf = (page: Page, title: string) =>
  page
    .getByRole("dialog", { name: title })
    .or(page.getByRole("alertdialog", { name: title }))

async function boxOf(locator: Locator) {
  const box = (await locator.boundingBox())!

  return {
    bottom: box.y + box.height,
    left: box.x,
    right: box.x + box.width,
    top: box.y,
    width: box.width,
  }
}

const boxesOf = (dialog: Locator, names: string[]) =>
  Promise.all(
    names.map((name) =>
      boxOf(dialog.getByRole("button", { exact: true, name })),
    ),
  )

/** The dialog's 24px inset and its border. */
const INSET = 25

for (const {
  actions,
  name,
  narrowWidth,
  open,
  stacked = actions,
  title,
  wideWidth,
} of DIALOGS) {
  test(`${name} is ${wideWidth}px wide with its actions in a row at 1024px`, async ({
    page,
  }) => {
    await page.setViewportSize(WIDE)
    await mockApi(page)
    await open(page)

    const dialog = dialogOf(page, title)

    await animationsEnd(dialog)

    const frame = await boxOf(dialog)
    const buttons = await boxesOf(dialog, actions)

    expect(frame.width).toBe(wideWidth)
    expect(buttons.at(-1)!.right).toBe(frame.right - INSET)
    expect(new Set(buttons.map(({ top }) => top)).size).toBe(1)
    buttons.slice(1).forEach(({ left }, index) => {
      expect(left).toBeGreaterThanOrEqual(buttons[index]!.right + 8)
    })
  })

  test(`${name} is ${narrowWidth}px wide with its actions stacked at 1023px`, async ({
    page,
  }) => {
    await page.setViewportSize(NARROW)
    await mockApi(page)
    await open(page)

    const dialog = dialogOf(page, title)

    await animationsEnd(dialog)

    const frame = await boxOf(dialog)
    const buttons = await boxesOf(dialog, stacked)

    expect(frame.width).toBe(narrowWidth)
    expect(new Set(buttons.map(({ width }) => width)).size).toBe(1)
    expect(buttons[0]!.width).toBeGreaterThanOrEqual(narrowWidth - 2 * INSET)
    buttons.slice(1).forEach(({ top }, index) => {
      expect(top).toBe(buttons[index]!.bottom + 8)
    })
  })
}

test("Delete sits on the left of a wide form's row, and Tab follows the row", async ({
  page,
}) => {
  await mockApi(page)
  await CONTAINER_FORM.open(page)

  const form = dialogOf(page, CONTAINER_FORM.title)
  const button = (name: string) => form.getByRole("button", { name })

  await animationsEnd(form)
  // Its label, past 16px of padding, starts at the inset.
  expect((await boxOf(button("Delete"))).left).toBe(
    (await boxOf(form)).left + INSET - 16,
  )

  await form.getByLabel("Capacity").focus()

  for (const name of CONTAINER_FORM.actions) {
    await page.keyboard.press("Tab")
    await expect(button(name)).toBeFocused()
  }
})

test("a field with a unit is as wide as the other fields, and its value clears the unit", async ({
  page,
}) => {
  await mockApi(page)
  await CONTAINER_FORM.open(page)

  const form = dialogOf(page, CONTAINER_FORM.title)

  await animationsEnd(form)

  const name = await boxOf(form.getByLabel("Name"))
  const field = form.getByLabel("Capacity")
  const capacity = await boxOf(field)
  const unit = form.getByText("ml", { exact: true })
  const valueEnd =
    capacity.right -
    (await field.evaluate((input) =>
      parseFloat(getComputedStyle(input).paddingRight),
    ))

  expect([capacity.left, capacity.right]).toEqual([name.left, name.right])
  expect((await boxOf(unit)).left).toBeGreaterThanOrEqual(valueEnd - 1)
  expect((await boxOf(unit)).right).toBeLessThanOrEqual(capacity.right)

  // The unit covers part of the field, which still takes the click.
  await page.mouse.click(capacity.right - 30, capacity.top + 24)
  await expect(field).toBeFocused()
})

test("Suggest starts at the left edge of the wide target dialog", async ({
  page,
}) => {
  await mockApi(page)
  await page.goto("/settings/water")
  await page.getByRole("button", { name: /^Daily target/ }).click()

  const dialog = dialogOf(page, "Daily target")

  await animationsEnd(dialog)
  expect(
    (await boxOf(dialog.getByRole("button", { name: "Suggest" }))).left,
  ).toBe((await boxOf(dialog)).left + INSET - 16)
})

test("a wide confirmation opens on its safe action, and Escape gives focus back", async ({
  page,
}) => {
  await mockApi(page)
  await page.goto("/settings")

  const logOut = page.getByRole("button", { name: "Log out" })

  await logOut.click()

  const dialog = dialogOf(page, "Log out of Weekilo?")

  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(dialog.getByRole("button", { name: "Log out" })).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
  await expect(logOut).toBeFocused()
})

for (const [language, names] of Object.entries({
  en: ["Delete", "Cancel", "Save"],
  es: ["Eliminar", "Cancelar", "Guardar"],
  "pt-BR": ["Excluir", "Cancelar", "Salvar"],
})) {
  // The form with the most actions; its Save keeps the room of its busy label at all times.
  test(`the three actions of a form fit its row in ${language}`, async ({
    page,
  }) => {
    await mockApi(page, language as Language)
    await CONTAINER_FORM.open(page)

    const form = page.getByRole("dialog")

    await animationsEnd(form)

    const frame = await boxOf(form)
    const buttons = await Promise.all(
      names.map((name) => boxOf(form.getByRole("button", { name }))),
    )

    expect(buttons[0]!.left).toBe(frame.left + INSET - 16)
    expect(buttons[1]!.left).toBeGreaterThanOrEqual(buttons[0]!.right + 8)
    expect(buttons[2]!.left).toBe(buttons[1]!.right + 8)
    expect(buttons[2]!.right).toBe(frame.right - INSET)
  })
}

for (const { actions, name, open, rows, title } of [
  {
    ...IMPORT_PREVIEW,
    rows: (dialog: Locator) =>
      dialog.getByRole("button", { name: /1 (date|row)/ }),
  },
  {
    ...JOINT_PICKER,
    rows: (dialog: Locator) => dialog.getByRole("checkbox"),
  },
]) {
  test(`${name} taller than 5/6 of the screen scrolls between its title and its actions`, async ({
    page,
  }) => {
    await page.setViewportSize(SHORT)
    await mockApi(page)
    await open(page)

    const dialog = dialogOf(page, title)

    await animationsEnd(dialog)

    const frame = await boxOf(dialog)

    expect(frame.bottom - frame.top).toBeCloseTo((SHORT.height * 5) / 6, 0)

    // A trial click scrolls the row into view and fails if anything covers it.
    for (const row of await rows(dialog).all()) {
      await row.click({ timeout: 3000, trial: true })
    }

    await expect(dialog.getByRole("heading").first()).toBeInViewport({
      ratio: 1,
    })

    for (const action of actions) {
      await expect(
        dialog.getByRole("button", { exact: true, name: action }),
      ).toBeInViewport({ ratio: 1 })
    }
  })
}

test.describe("on a wide touch screen", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { height: 800, width: 1280 },
  })

  test("a form is still a sheet", async ({ page }) => {
    await mockApi(page)
    await CONTAINER_FORM.open(page)

    const sheet = dialogOf(page, CONTAINER_FORM.title)

    await expect(sheet).toHaveAttribute("data-layout", "sheet")
    await animationsEnd(sheet)

    const save = await boxOf(sheet.getByRole("button", { name: "Save" }))

    expect((await boxOf(sheet)).width).toBe(430)
    expect(save.bottom).toBeLessThan(
      (await boxOf(sheet.getByLabel("Name"))).top,
    )
  })
})
