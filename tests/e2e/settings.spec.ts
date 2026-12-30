import {
  emptyWeek,
  expect,
  type Locator,
  noGoal,
  type Page,
  recordNotFound,
  type Route,
  signedInSession,
  test,
} from "./fixtures"
import { expectHoverAnswer, expectNoHoverAnswer } from "./hover"
import { animationsEnd, letTimePass } from "./waits"
import { openEntry } from "./open-entry"

const CSV_HEADER =
  "date,weight_kg,body_fat_percentage,muscle_percentage,resting_metabolism_kcal"

/** The origin the app runs on, which follows `E2E_PORT`; call after `page.goto`. */
function webOrigin(page: Page) {
  return new URL(page.url()).origin
}

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({
    body: JSON.stringify(body),
    contentType: "application/json",
    status,
  })
}

async function mockApi(page: Page) {
  await page.route("**/api/auth/session", (route) =>
    json(route, signedInSession),
  )
  await page.route("**/api/auth/logout", (route) => json(route, { ok: true }))
  await page.route("**/api/tokens", (route) => json(route, { items: [] }))
  await page.route("**/api/connected-apps", (route) =>
    json(route, { items: [] }),
  )
  await page.route("**/api/goal", (route) => json(route, noGoal))
  await page.route("**/api/dashboard/weekly", (route) => {
    return json(route, {
      current: emptyWeek,
      previous: { ...emptyWeek, isCurrentWeek: false, isPartialWeek: false },
    })
  })
  await page.route("**/api/measurements?*", (route) =>
    json(route, { items: [] }),
  )
}

const csvInput = (page: Page) =>
  page.locator('input[type="file"][accept*="csv"]')

async function importCsv(page: Page) {
  await csvInput(page).setInputFiles({
    buffer: Buffer.from(
      [CSV_HEADER, "2026-06-10,72.9,14.46,43.72,1700"].join("\n"),
    ),
    mimeType: "text/csv",
    name: "measurements.csv",
  })
}

// Scoped to the toast region: other sections have their own status text.
const toast = (page: Page) =>
  page.locator('[data-slot="toast-region"]').getByRole("status")
const failure = (page: Page) => page.getByRole("alert")

test("a row that opens something fills under the mouse, unless disabled", async ({
  context,
  page,
}) => {
  await mockApi(page)
  await mockSessionLanguage(page, "en")
  await page.goto("/settings")

  const goal = page.getByRole("button", { name: /^Goal/ })
  const preferences = page.getByRole("link", { name: /^Preferences/ })

  await expectHoverAnswer(goal)
  await expectHoverAnswer(preferences)

  await page.goto("/settings/data")

  const exportRow = page.getByRole("button", { name: "Download CSV" })

  await expect(exportRow).toBeEnabled()
  await context.setOffline(true)
  await expect(exportRow).toBeDisabled()
  await expectNoHoverAnswer(exportRow)
})

test("an account in English sees Settings in English", async ({ page }) => {
  await mockApi(page)
  // Registered after mockApi, so this answer takes precedence.
  await page.route("**/api/auth/session", (route) =>
    json(route, {
      user: { ...signedInSession.user, language: "en" },
    }),
  )
  await page.goto("/settings")

  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible()
  await expect(page.getByRole("link", { name: /^Entry fields/ })).toBeVisible()
  await expect(page.getByRole("link", { name: /^Preferences/ })).toBeVisible()
  await expect(page.locator("html")).toHaveAttribute("lang", "en")
})

/** Answers the session as an account in `language`, taking precedence over `mockApi`'s. */
async function mockSessionLanguage(page: Page, language: "en" | "pt-BR") {
  await page.route("**/api/auth/session", (route) =>
    json(route, { user: { ...signedInSession.user, language } }),
  )
}

test("the language row shows the account's language and the sheet saves a change at once", async ({
  page,
}) => {
  await mockApi(page)
  await mockSessionLanguage(page, "en")

  let patchBody: unknown = null

  await page.route("**/api/me", (route) => {
    patchBody = route.request().postDataJSON()

    return json(route, {
      user: { ...signedInSession.user, language: "pt-BR" },
    })
  })
  await page.goto("/settings/preferences")

  const region = page.getByRole("region", { name: "Language & units" })

  await expect(region.getByRole("button", { name: /Language/ })).toContainText(
    "English",
  )
  await region.getByRole("button", { name: /Language/ }).click()

  const option = (name: string) => page.getByRole("radio", { name })

  await expect(option("English")).toHaveAttribute("aria-checked", "true")
  await expect(option("Português (Brasil)")).toBeVisible()
  await expect(option("Español")).toBeVisible()

  await option("Português (Brasil)").click()

  await expect(
    page.getByRole("heading", { name: "Preferências" }),
  ).toBeVisible()
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR")
  expect(patchBody).toEqual({ language: "pt-BR" })
})

test("an account in pt-BR sees the language row in Portuguese", async ({
  page,
}) => {
  await mockApi(page)
  await mockSessionLanguage(page, "pt-BR")
  await page.goto("/settings/preferences")

  await expect(
    page.getByRole("heading", { name: "Preferências" }),
  ).toBeVisible()
  await expect(
    page
      .getByRole("region", { name: "Idioma e unidades" })
      .getByRole("button", { name: /Idioma/ }),
  ).toContainText("Português (Brasil)")
})

test("a failed language save reverts the language and shows the error", async ({
  page,
}) => {
  await mockApi(page)
  await mockSessionLanguage(page, "en")
  await page.route("**/api/me", (route) => route.fulfill({ status: 500 }))
  await page.goto("/settings/preferences")

  await page
    .getByRole("region", { name: "Language & units" })
    .getByRole("button", { name: /Language/ })
    .click()
  await page.getByRole("radio", { name: "Español" }).click()

  await expect(failure(page)).toBeVisible()
  await expect(page.getByRole("heading", { name: "Preferences" })).toBeVisible()
  await expect(page.locator("html")).toHaveAttribute("lang", "en")
  await expect(
    page
      .getByRole("region", { name: "Language & units" })
      .getByRole("button", { name: /Language/ }),
  ).toContainText("English")
})

test("a language save that fails after leaving Settings still reverts the language", async ({
  page,
}) => {
  await mockApi(page)
  await mockSessionLanguage(page, "en")

  let release = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })

  await page.route("**/api/me", async (route) => {
    await gate

    return route.fulfill({ status: 500 })
  })
  await page.goto("/settings/preferences")
  await page
    .getByRole("region", { name: "Language & units" })
    .getByRole("button", { name: /Language/ })
    .click()
  await page.getByRole("radio", { name: "Español" }).click()
  await expect(page.locator("html")).toHaveAttribute("lang", "es")

  await page.locator('a[href="/history"]').click()
  await expect(page).toHaveURL(/\/history/)
  release()

  // History has its own alerts; the toast is the last one rendered.
  await expect(failure(page).last()).toBeVisible()
  await expect(page.locator("html")).toHaveAttribute("lang", "en")
})

test("two failed language saves in a row end on the language the account has", async ({
  page,
}) => {
  await mockApi(page)
  await mockSessionLanguage(page, "en")

  let release = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })

  // Counted after the response is fulfilled, so the test can wait for both failures to land.
  let failedSaves = 0

  await page.route("**/api/me", async (route) => {
    await gate
    await route.fulfill({ status: 500 })
    failedSaves += 1
  })
  await page.goto("/settings/preferences")

  const row = page
    .getByRole("region", { name: /Language & units|Idioma y unidades/ })
    .getByRole("button", { name: /Language|Idioma/ })

  await row.click()
  await page.getByRole("radio", { name: "Español" }).click()
  await row.click()
  await page.getByRole("radio", { name: "Português (Brasil)" }).click()
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR")

  release()

  await expect.poll(() => failedSaves).toBe(2)
  await expect(failure(page)).toBeVisible()
  await expect(page.locator("html")).toHaveAttribute("lang", "en")
  await expect(page.getByRole("heading", { name: "Preferences" })).toBeVisible()
  await expect(row).toContainText("English")
})

const themeRow = (page: Page) => page.getByRole("button", { name: /^Tema/ })

async function chooseTheme(page: Page, name: string) {
  await themeRow(page).click()
  await page.getByRole("radio", { name }).click()
  await expect(themeRow(page)).toContainText(name)
}

test("the theme applies immediately, persists and Sistema follows the OS", async ({
  page,
}) => {
  await mockApi(page)
  await page.emulateMedia({ colorScheme: "light" })
  await page.goto("/settings/preferences")

  const html = page.locator("html")

  await expect(themeRow(page)).toContainText("Sistema")
  await expect(html).not.toHaveAttribute("data-theme", /.*/)

  await chooseTheme(page, "Escuro")
  await expect(html).toHaveAttribute("data-theme", "dark")
  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    "oklch(0.18 0 0)",
  )

  await page.reload()
  await expect(html).toHaveAttribute("data-theme", "dark")
  await expect(themeRow(page)).toContainText("Escuro")

  await chooseTheme(page, "Claro")
  await expect(html).toHaveAttribute("data-theme", "light")

  await chooseTheme(page, "Sistema")
  await expect(html).not.toHaveAttribute("data-theme", /.*/)
  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    "oklch(0.97 0 0)",
  )

  await page.emulateMedia({ colorScheme: "dark" })
  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    "oklch(0.18 0 0)",
  )
})

test("the theme row reflects the choice when storage is blocked", async ({
  page,
}) => {
  await mockApi(page)
  await page.addInitScript(() => {
    const blocked = () => {
      throw new Error("storage blocked")
    }

    Storage.prototype.getItem = blocked
    Storage.prototype.setItem = blocked
    Storage.prototype.removeItem = blocked
  })
  await page.goto("/settings/preferences")

  await expect(themeRow(page)).toContainText("Sistema")
  await chooseTheme(page, "Escuro")
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark")
})

test("the calendar week start choice changes the date picker's first column and persists", async ({
  page,
}) => {
  await mockApi(page)
  await page.route("**/api/measurements/by-date/*", (route) =>
    json(route, recordNotFound, 404),
  )

  const firstWeekday = page.getByRole("dialog").locator("th").first()

  await openEntry(page, "2026-06-10")
  await page.getByRole("button", { name: /^Data da medida/ }).click()
  await expect(
    page.getByRole("dialog", { name: "Escolher data" }),
  ).toBeVisible()
  await expect(firstWeekday).toHaveText(/^\s*seg/i)
  await page.keyboard.press("Escape")

  await page.goto("/settings/preferences")
  const sundayStart = page.getByRole("switch", {
    name: "Calendário começa no domingo",
  })

  await expect(sundayStart).toHaveAttribute("aria-checked", "false")
  await sundayStart.click()
  await expect(sundayStart).toHaveAttribute("aria-checked", "true")

  await openEntry(page, "2026-06-10")
  await page.getByRole("button", { name: /^Data da medida/ }).click()
  await expect(
    page.getByRole("dialog", { name: "Escolher data" }),
  ).toBeVisible()
  await expect(firstWeekday).toHaveText(/^\s*dom/i)
  await page.keyboard.press("Escape")

  await page.goto("/settings/preferences")
  await expect(sundayStart).toHaveAttribute("aria-checked", "true")
})

test("the settings card has no in-flow status", async ({ page }) => {
  await mockApi(page)
  await page.goto("/settings")

  await expect(page.getByRole("heading", { name: "Ajustes" })).toBeVisible()
  await expect(failure(page)).toHaveCount(0)
})

test("export downloads the CSV and shows a success toast that auto-dismisses", async ({
  page,
}) => {
  await mockApi(page)
  await page.route("**/api/export/csv", (route) =>
    route.fulfill({
      body: `${CSV_HEADER}\n2026-06-10,72.9,14.46,43.72,1700`,
      contentType: "text/csv",
      status: 200,
    }),
  )
  await page.goto("/settings/data")

  const downloadPromise = page.waitForEvent("download")

  await page.getByRole("button", { name: "Baixar CSV" }).click()

  expect((await downloadPromise).suggestedFilename()).toBe(
    "weekilo-measurements.csv",
  )
  await expect(toast(page)).toHaveText("CSV baixado")
  await expect(toast(page)).toHaveText("", { timeout: 5000 })
})

async function mockJsonExport(page: Page, until?: Promise<void>) {
  await page.route("**/api/export/json", async (route) => {
    await until
    await route.fulfill({
      body: JSON.stringify({
        version: 1,
        exportedAt: "2026-06-10T12:00:00.000Z",
        measurements: [],
        goals: [],
        water: [],
      }),
      contentType: "application/json",
      headers: {
        "content-disposition": 'attachment; filename="weekilo-export.json"',
      },
    })
  })
}

test("Download JSON saves every kind of data in one file", async ({ page }) => {
  await mockApi(page)
  await mockJsonExport(page)
  await page.goto("/settings/data")

  const downloadPromise = page.waitForEvent("download")

  await page.getByRole("button", { name: "Baixar JSON" }).click()

  expect((await downloadPromise).suggestedFilename()).toBe(
    "weekilo-export.json",
  )
  await expect(toast(page)).toHaveText("JSON baixado")
})

type ShareWindow = Window & { shared: { name: string; type: string }[] }

/** Chromium on Linux has no share sheet, so this one records the files, after throwing each of `errors` once. */
async function mockShareSheet(
  page: Page,
  { errors = [], types }: { errors?: string[]; types: string[] },
) {
  await page.addInitScript(
    ({ errors, types }) => {
      const shared: ShareWindow["shared"] = []

      Object.assign(window, { shared })
      navigator.canShare = (data) =>
        data?.files?.every((file) => types.includes(file.type)) ?? false
      navigator.share = async (data) => {
        const error = errors.shift()

        if (error) {
          throw new DOMException("", error)
        }

        shared.push(
          ...(data?.files ?? []).map(({ name, type }) => ({ name, type })),
        )
      }
    },
    { errors, types },
  )
}

const sharedFiles = (page: Page) =>
  page.evaluate(() => (window as unknown as ShareWindow).shared)

const JSON_FILE = { name: "weekilo-export.json", type: "application/json" }

test("the export row hands the file to the device's share sheet", async ({
  page,
}) => {
  await mockApi(page)
  await mockJsonExport(page)
  await mockShareSheet(page, { types: ["text/csv", "application/json"] })
  await page.goto("/settings/data")
  await expect(page.getByRole("button", { name: "Exportar CSV" })).toBeVisible()
  await page.getByRole("button", { name: "Exportar JSON" }).click()

  await expect.poll(() => sharedFiles(page)).toEqual([JSON_FILE])
  await expect(toast(page)).toHaveText("")
})

test("the exports and the imports are separate groups, under the agent instructions", async ({
  page,
}) => {
  await mockApi(page)
  await mockShareSheet(page, { types: ["text/csv", "application/json"] })
  await page.goto("/settings/data")

  const buttons = (group: string) =>
    page.getByRole("region", { exact: true, name: group }).getByRole("button")

  for (const [group, names] of [
    [
      "Exportar",
      ["Baixar CSV", "Exportar CSV", "Baixar JSON", "Exportar JSON"],
    ],
    ["Importar", ["Importar CSV", "Formato do CSV", "Importar JSON"]],
  ] as const) {
    await expect(buttons(group)).toHaveCount(names.length)

    for (const [index, name] of names.entries()) {
      await expect(buttons(group).nth(index)).toHaveAccessibleName(
        new RegExp(`^${name}`),
      )
    }
  }

  await expect(page.getByText("O CSV leva só as medidas")).toBeVisible()

  const copy = await page
    .getByRole("button", { name: /^Copiar instruções/ })
    .boundingBox()
  const firstExport = await buttons("Exportar").first().boundingBox()

  expect(copy && firstExport && copy.y < firstExport.y).toBe(true)
})

test("only the formats the browser can share get an export row", async ({
  page,
}) => {
  await mockApi(page)
  await mockShareSheet(page, { types: ["text/csv"] })
  await page.goto("/settings/data")

  await expect(page.getByRole("button", { name: "Exportar CSV" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Baixar JSON" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Exportar JSON" })).toHaveCount(
    0,
  )
})

test("a file that took too long to load is shared with a second tap, without loading again", async ({
  page,
}) => {
  await mockApi(page)
  await mockJsonExport(page)
  await mockShareSheet(page, {
    errors: ["NotAllowedError"],
    types: ["application/json"],
  })

  let requests = 0

  page.on("request", (request) => {
    requests += request.url().endsWith("/api/export/json") ? 1 : 0
  })
  await page.goto("/settings/data")
  await page.getByRole("button", { name: "Exportar JSON" }).click()
  await expect(toast(page)).toContainText("O arquivo está pronto.")
  await toast(page).getByRole("button", { name: "Exportar" }).click()

  await expect.poll(() => sharedFiles(page)).toEqual([JSON_FILE])
  expect(requests).toBe(1)
})

test("a share the browser keeps refusing says to download instead", async ({
  page,
}) => {
  await mockApi(page)
  await mockJsonExport(page)
  await mockShareSheet(page, {
    errors: ["NotAllowedError", "NotAllowedError"],
    types: ["application/json"],
  })
  await page.goto("/settings/data")
  await page.getByRole("button", { name: "Exportar JSON" }).click()
  await toast(page).getByRole("button", { name: "Exportar" }).click()

  await expect(failure(page)).toContainText(
    "Não foi possível exportar o arquivo.",
  )
})

test("the account can't be deleted while its file loads to be shared", async ({
  page,
}) => {
  await mockApi(page)

  let release: () => void = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })

  await mockJsonExport(page, gate)
  await mockShareSheet(page, { types: ["application/json"] })
  await page.goto("/settings/delete-account")

  const deleteButton = page.getByRole("button", { name: "Excluir conta" })

  await page.getByRole("button", { name: "Exportar JSON" }).click()
  await expect(deleteButton).toBeDisabled()
  await expect(
    page.getByRole("button", { name: "Exportar JSON" }),
  ).toBeDisabled()
  release()
  await expect(deleteButton).toBeEnabled()
  await expect.poll(() => sharedFiles(page)).toEqual([JSON_FILE])
})

test("a failed JSON export says so", async ({ page }) => {
  await mockApi(page)
  await page.route("**/api/export/json", (route) =>
    route.fulfill({ status: 503 }),
  )
  await page.goto("/settings/data")
  await page.getByRole("button", { name: "Baixar JSON" }).click()

  await expect(failure(page)).toContainText("Não foi possível exportar o JSON.")
})

/** The place and text of every row on the screen, which a running action must leave alone. */
const rowsLayout = (page: Page) =>
  page
    .getByRole("main")
    .getByRole("region")
    .getByRole("button")
    .evaluateAll((rows) =>
      rows.map((row) => {
        const { height, width, x, y } = row.getBoundingClientRect()
        const texts: unknown[] = []
        const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT)

        while (walker.nextNode()) {
          const range = document.createRange()

          range.selectNodeContents(walker.currentNode)

          const box = range.getBoundingClientRect()

          texts.push([walker.currentNode.textContent, box.x, box.y, box.width])
        }

        return { height, texts, width, x, y }
      }),
    )

for (const [name, url] of [
  ["Baixar CSV", "**/api/export/csv"],
  ["Exportar CSV", "**/api/export/csv"],
  ["Importar CSV", "**/api/import/csv/preview"],
  ["Importar JSON", "**/api/import/json/preview"],
] as const) {
  test(`${name} shows a spinner after its label and blocks every action, moving nothing`, async ({
    page,
  }) => {
    await mockApi(page)
    await mockShareSheet(page, { types: ["text/csv", "application/json"] })

    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })

    await page.route(url, async (route) => {
      await gate
      await route.abort()
    })
    await page.goto("/settings/data")

    const row = page.getByRole("button", { name })
    const spinner = row.locator('[data-slot="spinner"]')

    await expect(row).toBeVisible()
    // Scroll first: the click would otherwise scroll the row into view and move it.
    await row.scrollIntoViewIfNeeded()

    const before = await rowsLayout(page)

    if (name.startsWith("Importar")) {
      const type = name === "Importar CSV" ? "csv" : "json"

      await page
        .locator(`input[type="file"][accept*="${type}"]`)
        .setInputFiles({
          buffer: Buffer.from("{}"),
          mimeType: type === "csv" ? "text/csv" : "application/json",
          name: `file.${type}`,
        })
    } else {
      await row.click()
      await page.mouse.move(0, 0)
    }

    await expect(spinner).toBeVisible()

    for (const action of [
      "Baixar CSV",
      "Exportar CSV",
      "Baixar JSON",
      "Exportar JSON",
      "Importar CSV",
      "Importar JSON",
    ]) {
      await expect(page.getByRole("button", { name: action })).toBeDisabled()
    }

    await animationsEnd(row)
    expect(await rowsLayout(page)).toEqual(before)

    const textRight = await row
      .getByText(name, { exact: true })
      .evaluate((label) => {
        const range = document.createRange()

        range.selectNode(label.firstChild!)

        return range.getBoundingClientRect().right
      })
    const spinnerBox = (await spinner.boundingBox())!

    // From the center, since the box grows and shrinks as the 16px icon turns.
    expect(spinnerBox.x + spinnerBox.width / 2 - textRight).toBeCloseTo(16, 0)
    release()
    await expect(failure(page)).toBeVisible()
    await expect(spinner).toHaveCount(0)
    await expect(row).toBeEnabled()
    expect(await rowsLayout(page)).toEqual(before)
  })
}

test("an export failure stays until dismissed with the full text", async ({
  page,
}) => {
  await mockApi(page)
  await page.route("**/api/export/csv", (route) =>
    json(
      route,
      {
        action: "Try again.",
        code: "INTERNAL_ERROR",
        message: "Unexpected internal error.",
        name: "InternalServerError",
        statusCode: 500,
      },
      500,
    ),
  )
  await page.goto("/settings/data")
  await page.getByRole("button", { name: "Baixar CSV" }).click()

  await expect(failure(page)).toContainText("Erro interno inesperado.")
  await expect(failure(page)).toContainText("Tente novamente em instantes.")
  await letTimePass(page, 3500)
  await expect(failure(page)).toBeVisible()

  await failure(page).getByRole("button", { name: "Fechar" }).click()
  await expect(failure(page)).toHaveCount(0)
})

const PREVIEW = {
  counts: { created: 2, invalid: 1, noMeasurement: 1, updated: 1 },
  ignoredColumns: ["IMC"],
  invalidRows: [
    {
      code: "NUMBER_INVALID",
      column: "Sono",
      row: 5,
      value: "6-7",
    },
  ],
  period: { from: "2026-06-25", to: "2026-06-28" },
  updatedDates: ["2026-06-28"],
}

async function mockPreview(page: Page, preview: unknown = PREVIEW) {
  await page.route("**/api/import/csv/preview", (route) => json(route, preview))
}

const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "Importar CSV" })

test("the info button beside Importar CSV explains the file format", async ({
  page,
}) => {
  await mockApi(page)
  await page.goto("/settings/data")

  const help = page.getByRole("dialog", { name: "Formato do CSV" })

  await expect(page.getByText("Colunas obrigatórias")).toBeHidden()
  await page.getByRole("button", { name: "Formato do CSV" }).click()
  await expect(help).toContainText(
    "Colunas obrigatórias: Data e Peso. Datas em DD/MM/AAAA ou AAAA-MM-DD.",
  )
  await expect(help).toContainText("Colunas desconhecidas, como IMC")
  await help.getByRole("button", { name: "Fechar" }).click()
  await expect(help).toHaveCount(0)
  await expect(
    page.getByRole("button", { name: "Formato do CSV" }),
  ).toBeFocused()
})

test("choosing a file shows the preview and writes nothing until confirmed", async ({
  page,
}) => {
  await mockApi(page)
  await mockPreview(page)

  let imports = 0

  await page.route("**/api/import/csv", (route) => {
    imports += 1

    return json(route, { created: 2, skippedInvalid: 1, updated: 1 })
  })
  await page.goto("/settings/data")
  await importCsv(page)

  await expect(dialog(page)).toContainText("Período: 25/06/2026 a 28/06/2026")
  await expect(dialog(page)).toContainText("Colunas ignoradas: IMC")
  await expect(
    dialog(page).getByRole("button", {
      name: /^Sono: número inválido .* 1 linha$/,
    }),
  ).toBeVisible()
  await expect(
    dialog(page).getByRole("button", {
      name: "Datas que serão atualizadas 1 data",
    }),
  ).toBeVisible()
  expect(imports).toBe(0)

  await dialog(page)
    .getByRole("button", { name: "Pular inválidas e importar" })
    .click()

  await expect(toast(page)).toHaveText(
    "3 medidas importadas (2 novas, 1 atualizada) · 1 inválida pulada",
  )
  await expect(dialog(page)).toHaveCount(0)
  expect(imports).toBe(1)
})

test("each preview group opens its full list in a sheet", async ({ page }) => {
  await mockApi(page)
  await mockPreview(page, {
    ...PREVIEW,
    counts: { created: 2, invalid: 40, noMeasurement: 0, updated: 0 },
    invalidRows: Array.from({ length: 40 }, (_, index) => ({
      code: "DATE_INVALID",
      column: "Data",
      row: index + 2,
      value: `${index + 1}/05`,
    })),
    updatedDates: [],
  })
  await page.goto("/settings/data")
  await importCsv(page)

  const group = dialog(page).getByRole("button", {
    name: /^Data .* 40 linhas$/,
  })

  await expect(group.locator("svg")).toHaveAttribute("width", "20")

  await expect(dialog(page).getByText("Linha 2", { exact: true })).toHaveCount(
    0,
  )
  await group.click()

  const sheet = page.getByRole("dialog", { name: "Data inválida" })

  await expect(sheet).toContainText("Use DD/MM/AAAA ou AAAA-MM-DD.")
  await expect(sheet.getByRole("listitem")).toHaveCount(40)
  await expect(sheet.getByRole("listitem").last()).toHaveText("Linha 4140/05")
  await sheet.getByRole("button", { name: "Fechar" }).click()
  await expect(sheet).toHaveCount(0)
  await expect(dialog(page)).toBeVisible()
  await expect(group).toBeFocused()
})

test("the preview explains invalid rows in the account's language", async ({
  page,
}) => {
  await mockApi(page)
  await mockProfile(page, { language: "es" })
  await mockPreview(page)
  await page.goto("/settings/data")
  await csvInput(page).setInputFiles({
    buffer: Buffer.from("Data,Peso"),
    mimeType: "text/csv",
    name: "history.csv",
  })

  await expect(
    page.getByRole("dialog", { name: "Importar CSV" }).getByRole("button", {
      name: "Sono: número no válido Usa solo dígitos, con punto o coma decimal. 1 fila",
    }),
  ).toBeVisible()
})

test("cancelling the preview leaves the data unchanged", async ({ page }) => {
  await mockApi(page)
  await mockPreview(page)

  let imports = 0

  await page.route("**/api/import/csv", (route) => {
    imports += 1

    return json(route, { created: 0, skippedInvalid: 0, updated: 0 })
  })
  await page.goto("/settings/data")
  await importCsv(page)
  await dialog(page).getByRole("button", { name: "Cancelar" }).click()

  await expect(dialog(page)).toHaveCount(0)
  expect(imports).toBe(0)
})

test("a file without invalid rows offers Importar", async ({ page }) => {
  await mockApi(page)
  await mockPreview(page, {
    ...PREVIEW,
    counts: { created: 1, invalid: 0, noMeasurement: 0, updated: 0 },
    invalidRows: [],
    updatedDates: [],
  })
  await page.goto("/settings/data")
  await importCsv(page)

  await expect(
    dialog(page).getByRole("button", { exact: true, name: "Importar" }),
  ).toBeVisible()
})

test("the import counts fit their tiles on a phone", async ({ page }) => {
  await page.setViewportSize({ height: 844, width: 320 })
  await mockApi(page)
  await mockPreview(page)
  await page.goto("/settings/data")
  await importCsv(page)

  const tiles = dialog(page).locator("dl > div")

  await expect(tiles).toHaveCount(4)

  for (const tile of await tiles.all()) {
    expect(await tile.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    )
  }
})

test("the write action is hidden when no row would be written", async ({
  page,
}) => {
  await mockApi(page)
  await mockPreview(page, {
    ...PREVIEW,
    counts: { created: 0, invalid: 1, noMeasurement: 0, updated: 0 },
    period: null,
    updatedDates: [],
  })
  await page.goto("/settings/data")
  await importCsv(page)

  await expect(
    dialog(page).getByRole("button", { name: "Cancelar" }),
  ).toBeVisible()
  await expect(
    dialog(page).getByRole("button", { name: /importar/i }),
  ).toHaveCount(0)
})

test("a file-level error shows a persistent toast and no dialog", async ({
  page,
}) => {
  await mockApi(page)
  await page.route("**/api/import/csv/preview", (route) =>
    json(
      route,
      {
        action: "Add the column.",
        code: "CSV_MISSING_COLUMN",
        message: "A required column is missing.",
        name: "ValidationError",
        params: { alternative: "weight_kg", column: "Peso" },
        statusCode: 400,
      },
      400,
    ),
  )
  await page.goto("/settings/data")
  await importCsv(page)

  await expect(failure(page)).toContainText(
    'A coluna obrigatória "Peso" não foi encontrada.',
  )
  await expect(dialog(page)).toHaveCount(0)
  await letTimePass(page, 3500)
  await expect(failure(page)).toBeVisible()
  await expect(page.getByRole("button", { name: "Importar CSV" })).toBeEnabled()
})

const JSON_PREVIEW = {
  exportedAt: "2026-06-10T12:00:00.000Z",
  measurements: { created: 2, replacedDates: ["2026-06-01"] },
  goals: {
    created: 1,
    ignored: [
      {
        type: "lose",
        targetWeightKg: 75,
        startDate: "2026-05-01",
        endDate: null,
      },
    ],
  },
  water: { created: 14, ignoredDates: ["2026-05-20"] },
}

/** Picks a JSON file whose preview is `preview`; `imports` collects the bodies sent to be written. */
async function chooseJson(page: Page, preview: unknown = JSON_PREVIEW) {
  const imports: unknown[] = []

  await page.route("**/api/import/json/preview", (route) =>
    json(route, preview),
  )
  await page.route("**/api/import/json", (route) => {
    imports.push(route.request().postDataJSON())

    return json(route, { measurements: 3, goals: 1, water: 14 })
  })
  await page.goto("/settings/data")
  await pickJsonFile(page)

  return {
    dialog: page.getByRole("dialog", { name: "Importar JSON" }),
    imports,
  }
}

async function pickJsonFile(page: Page) {
  await page.locator('input[type="file"][accept*="json"]').setInputFiles({
    buffer: Buffer.from('{"version":1}'),
    mimeType: "application/json",
    name: "weekilo-export.json",
  })
}

test("Import JSON shows what it adds, replaces and ignores, and writes only once confirmed", async ({
  page,
}) => {
  await mockApi(page)

  const { dialog, imports } = await chooseJson(page)

  await expect(dialog).toContainText("Arquivo exportado em 10/06/2026.")
  await expect(dialog.locator("dl")).toHaveText(
    /2dias novos1dias substituídos1metas novas1metas ignoradas14dias de água novos1dias de água ignorados/,
  )
  await expect(
    dialog.getByRole("button", { name: "Dias que serão substituídos 1 data" }),
  ).toBeVisible()
  await expect(
    dialog.getByRole("button", { name: "Água que será ignorada 1 data" }),
  ).toBeVisible()
  await dialog
    .getByRole("button", { name: "Metas que serão ignoradas 1 meta" })
    .click()

  const list = page.getByRole("dialog", { name: "Metas que serão ignoradas" })

  await expect(list.getByRole("listitem")).toHaveText(
    "Perder · 75,0 kgdesde 01/05/2026",
  )
  await list.getByRole("button", { name: "Fechar" }).click()
  await expect(list).toHaveCount(0)
  expect(imports).toEqual([])

  await dialog.getByRole("button", { name: "Importar", exact: true }).click()

  await expect(toast(page)).toHaveText(
    "Importado: 3 dias, 1 meta, 14 dias de água",
  )
  await expect(dialog).toHaveCount(0)
  expect(imports).toEqual([{ version: 1 }])
})

test("cancelling the JSON preview writes nothing", async ({ page }) => {
  await mockApi(page)

  const { dialog, imports } = await chooseJson(page)

  await dialog.getByRole("button", { name: "Cancelar" }).click()
  await expect(dialog).toHaveCount(0)
  expect(imports).toEqual([])
})

test("a JSON file with nothing new offers no import", async ({ page }) => {
  await mockApi(page)

  const { dialog } = await chooseJson(page, {
    ...JSON_PREVIEW,
    goals: { created: 0, ignored: [] },
    measurements: { created: 0, replacedDates: [] },
    water: { created: 0, ignoredDates: [] },
  })

  await expect(dialog).toContainText("Não há nada novo nele.")
  await expect(dialog.getByRole("button", { name: "Cancelar" })).toBeVisible()
  await expect(dialog.getByRole("button", { name: "Importar" })).toHaveCount(0)
})

test("a refused JSON file says where the problem is and opens no preview", async ({
  page,
}) => {
  await mockApi(page)
  await page.route("**/api/import/json/preview", (route) =>
    json(
      route,
      {
        action: "Export the data again.",
        code: "ACCOUNT_FILE_INVALID",
        message: "The file has an invalid value.",
        name: "ValidationError",
        params: { path: "measurements[3].weightKg" },
        statusCode: 400,
      },
      400,
    ),
  )
  await page.goto("/settings/data")
  await pickJsonFile(page)

  await expect(failure(page)).toContainText(
    "O arquivo tem um valor inválido em measurements[3].weightKg.",
  )
  await expect(page.getByRole("dialog")).toHaveCount(0)
})

test("logout asks for confirmation and returns to the login screen", async ({
  page,
}) => {
  await mockApi(page)
  await page.goto("/settings")
  await page.getByRole("button", { name: "Sair" }).click()

  const dialog = page.getByRole("alertdialog", { name: "Sair do Weekilo" })

  await expect(dialog).toBeVisible()
  // With nothing left to sync, the title is the whole question.
  await expect(dialog.locator("p")).toHaveCount(0)
  await dialog.getByRole("button", { name: "Sair", exact: true }).click()

  await expect(page.getByRole("heading", { name: "Entrar" })).toBeVisible()
})

async function openDeleteAccountDialog(page: Page) {
  await page.goto("/settings")
  await page.getByRole("link", { name: "Excluir conta" }).click()
  await expect(
    page.getByRole("heading", { name: "Excluir conta" }),
  ).toBeVisible()
  await expect(
    page.getByRole("button", { name: /^Baixar JSON/ }),
  ).toContainText("baixe tudo em JSON antes")
  await page.getByRole("button", { name: "Excluir conta" }).click()

  return page.getByRole("alertdialog", { name: "Excluir sua conta?" })
}

test("deleting the account asks for confirmation, then returns to the login screen", async ({
  page,
}) => {
  const methods: string[] = []

  await mockApi(page)
  await page.route("**/api/me", (route) => {
    methods.push(route.request().method())

    return json(route, { ok: true })
  })

  const dialog = await openDeleteAccountDialog(page)

  await dialog.getByRole("button", { name: "Cancelar" }).click()
  await expect(dialog).toHaveCount(0)
  expect(methods).not.toContain("DELETE")

  await page.getByRole("button", { name: "Excluir conta" }).click()
  await dialog.getByRole("button", { name: "Excluir conta" }).click()

  await expect(page.getByRole("heading", { name: "Entrar" })).toBeVisible()
  await expect(toast(page)).toHaveText("Conta excluída")
  await expect(page).toHaveURL("/")
  expect(methods.filter((method) => method === "DELETE")).toHaveLength(1)
})

test("a failed account deletion keeps the user signed in and says why", async ({
  page,
}) => {
  await mockApi(page)
  await page.route("**/api/me", (route) => route.fulfill({ status: 503 }))

  const dialog = await openDeleteAccountDialog(page)

  await dialog.getByRole("button", { name: "Excluir conta" }).click()

  await expect(failure(page)).toContainText("Não foi possível excluir a conta.")
  await expect(dialog).toHaveCount(0)
  await expect(
    page.getByRole("heading", { name: "Excluir conta" }),
  ).toBeVisible()
})

test("the delete account screen exports the JSON in place and holds the deletion until it finishes", async ({
  page,
}) => {
  await mockApi(page)

  let release: () => void = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })

  await mockJsonExport(page, gate)
  await page.goto("/settings/delete-account")

  const deleteButton = page.getByRole("button", { name: "Excluir conta" })
  const downloadPromise = page.waitForEvent("download")

  await expect(deleteButton).toBeEnabled()
  await page.getByRole("button", { name: /^Baixar JSON/ }).click()
  await expect(
    page.getByRole("button", { name: /^Baixar JSON/ }),
  ).toBeDisabled()
  await expect(deleteButton).toBeDisabled()
  release()

  expect((await downloadPromise).suggestedFilename()).toBe(
    "weekilo-export.json",
  )
  await expect(toast(page)).toHaveText("JSON baixado")
  await expect(deleteButton).toBeEnabled()
  await expect(page).toHaveURL("/settings/delete-account")
})

test("an export finishes after leaving its screen, and stays busy on the way back", async ({
  page,
}) => {
  await mockApi(page)

  let release: () => void = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })

  await mockJsonExport(page, gate)
  await page.goto("/settings")
  await page.getByRole("link", { name: "Excluir conta" }).click()
  await page.getByRole("button", { name: /^Baixar JSON/ }).click()
  await page.getByRole("link", { name: "Voltar" }).click()
  await page.getByRole("link", { name: "Excluir conta" }).click()
  await expect(
    page.getByRole("button", { name: /^Baixar JSON/ }),
  ).toBeDisabled()
  await page.getByRole("link", { name: "Voltar" }).click()
  await expect(page).toHaveURL("/settings")

  const downloadPromise = page.waitForEvent("download", { timeout: 5000 })

  release()
  expect((await downloadPromise).suggestedFilename()).toBe(
    "weekilo-export.json",
  )
  await expect(toast(page)).toHaveText("JSON baixado")
})

test("the account can't be deleted offline", async ({ context, page }) => {
  await mockApi(page)
  await page.goto("/settings/delete-account")

  const button = page.getByRole("button", { name: "Excluir conta" })

  await expect(button).toBeEnabled()
  await context.setOffline(true)
  await expect(button).toBeDisabled()
})

test("a dialog stacks full-width actions, the safe one first, at least 44px tall", async ({
  page,
}) => {
  await mockApi(page)
  await page.goto("/settings")
  await page.getByRole("button", { name: "Sair" }).click()

  const dialog = page.getByRole("alertdialog", { name: "Sair do Weekilo" })
  const cancel = dialog.getByRole("button", { name: "Cancelar" })
  const confirm = dialog.getByRole("button", { name: "Sair", exact: true })

  await expect(confirm).toBeVisible()
  await animationsEnd(dialog)

  const cancelBox = await cancel.boundingBox()
  const confirmBox = await confirm.boundingBox()
  const dialogBox = await dialog.boundingBox()

  expect(cancelBox?.height).toBeGreaterThanOrEqual(44)
  expect(confirmBox?.height).toBeGreaterThanOrEqual(44)
  expect(cancelBox?.width).toBe(confirmBox?.width)
  expect(cancelBox?.y).toBeLessThan(confirmBox?.y ?? 0)
  expect(cancelBox?.width).toBeGreaterThan((dialogBox?.width ?? 0) / 2)
})

test("every Settings row and copy button is at least 44px tall", async ({
  page,
}) => {
  await mockApi(page)

  const expectTall = async (target: Locator) => {
    await expect(target).toBeVisible()
    expect((await target.boundingBox())?.height).toBeGreaterThanOrEqual(44)
  }

  await page.goto("/settings")
  await expectTall(page.getByRole("button", { name: /^Meta/ }))
  await expectTall(page.getByRole("button", { name: "Sair" }))

  for (const name of [/^Água/, /^Preferências/, "Importar e exportar"]) {
    await expectTall(page.getByRole("link", { name }))
  }

  for (const [path, names] of [
    ["/settings/preferences", [/^Altura/, /^Tema/]],
    [
      "/settings/data",
      [
        "Baixar CSV",
        "Baixar JSON",
        "Importar CSV",
        "Importar JSON",
        "Formato do CSV",
        /^Copiar instruções/,
      ],
    ],
    ["/settings/ai-agents", ["Copiar URL", "Criar token", "Como conectar"]],
  ] as const) {
    await page.goto(path)

    for (const name of names) {
      await expectTall(page.getByRole("button", { name }).first())
    }
  }

  for (const [path, name] of [
    ["/settings/preferences", /^Calendário começa/],
    ["/settings/reminders", /^Lembrar de registrar/],
  ] as const) {
    await page.goto(path)
    await expectTall(page.getByRole("switch", { name }).locator("xpath=.."))
  }
})

async function openSlowLogoutDialog(page: Page) {
  await mockApi(page)

  let release: () => void = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })

  await page.route("**/api/auth/logout", async (route) => {
    await gate
    await json(route, { ok: true })
  })
  await page.goto("/settings")
  await page.getByRole("button", { name: "Sair" }).click()

  const dialog = page.getByRole("alertdialog", { name: "Sair do Weekilo" })
  const confirm = dialog.getByRole("button", { name: "Sair", exact: true })
  await animationsEnd(dialog)

  const labelWidth = (
    await confirm.locator('[data-slot="busy-label"]').boundingBox()
  )?.width

  await confirm.click()

  return {
    confirm: dialog.getByRole("button", { name: "Saindo" }),
    labelWidth,
    release,
  }
}

test("a confirming dialog button shows a hidden spinner before the busy text", async ({
  page,
}) => {
  const { confirm, labelWidth, release } = await openSlowLogoutDialog(page)
  const spinner = confirm.locator('[data-slot="spinner"]')

  await expect(confirm).toBeDisabled()
  await expect(spinner).toBeVisible()
  await expect(spinner).toHaveAttribute("aria-hidden", "true")
  expect(
    (await confirm.locator('[data-slot="busy-label"]').boundingBox())?.width,
  ).toBe(labelWidth)
  release()
  await expect(page.getByRole("heading", { name: "Entrar" })).toBeVisible()
})

test("the busy spinner is static with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })

  const { confirm, release } = await openSlowLogoutDialog(page)
  const leaf = confirm.locator('[data-slot="spinner"]')

  await expect(leaf).toBeAttached()
  await expect(leaf).toHaveCSS("animation-name", "none")
  release()
})

test("a toast sits above the tab bar without shifting the layout", async ({
  page,
}) => {
  await mockApi(page)
  await page.route("**/api/export/csv", (route) =>
    route.fulfill({ body: CSV_HEADER, contentType: "text/csv" }),
  )
  await page.goto("/settings/data")

  const exportButton = page.getByRole("button", { name: "Baixar CSV" })

  // Scroll first: the click would otherwise scroll the page and move the title.
  await exportButton.scrollIntoViewIfNeeded()

  const title = page.getByRole("heading", { name: "Importar e exportar" })
  const titleBox = await title.boundingBox()

  await exportButton.click()

  const pill = toast(page).locator('[data-slot="toast"]')

  await expect(pill).toBeVisible()
  expect(await title.boundingBox()).toEqual(titleBox)

  const pillBox = await pill.boundingBox()
  const barBox = await page.locator('[data-slot="tab-bar"]').boundingBox()

  expect(pillBox && barBox && pillBox.y + pillBox.height <= barBox.y).toBe(true)
})

async function mockProfile(
  page: Page,
  user: Partial<typeof signedInSession.user>,
) {
  const sessionUser = { ...signedInSession.user, ...user }
  const updates: unknown[] = []

  await page.route("**/api/auth/session", (route) =>
    json(route, { user: sessionUser }),
  )
  await page.route("**/api/me", (route) => {
    const update = route.request().postDataJSON() as Record<string, unknown>

    updates.push(update)
    Object.assign(sessionUser, update)

    return json(route, { user: sessionUser })
  })

  return updates
}

const heightRow = (page: Page) => page.getByRole("button", { name: /^Altura/ })
const heightDialog = (page: Page) =>
  page.getByRole("dialog", { name: "Altura" })

test("a missing height is flagged, and saving one updates the row", async ({
  page,
}) => {
  await mockApi(page)
  const updates = await mockProfile(page, { heightCm: null })

  await page.goto("/settings/preferences")
  await expect(heightRow(page)).toContainText("Não informada")
  await expect(heightRow(page)).toContainText(
    "Informe sua altura para calcular o IMC.",
  )

  await heightRow(page).click()
  await heightDialog(page).getByLabel("Altura").pressSequentially("172")
  await heightDialog(page).getByRole("button", { name: "Salvar" }).click()

  await expect(heightDialog(page)).toBeHidden()
  await expect(toast(page)).toHaveText("Altura salva")
  await expect(heightRow(page)).toContainText("172 cm")
  await expect(heightRow(page)).not.toContainText("Informe sua altura")
  expect(updates).toEqual([{ heightCm: 172 }])
})

test("an out-of-range height shows the limits and sends nothing", async ({
  page,
}) => {
  await mockApi(page)
  const updates = await mockProfile(page, { heightCm: 180 })

  await page.goto("/settings/preferences")
  await expect(heightRow(page)).toContainText("180 cm")
  await heightRow(page).click()

  const field = heightDialog(page).getByLabel("Altura")

  await expect(field).toHaveValue("180")
  await field.press("Backspace")
  await field.press("Backspace")
  await heightDialog(page).getByRole("button", { name: "Salvar" }).click()

  await expect(heightDialog(page)).toContainText(
    "Use um valor entre 50 e 250 cm.",
  )
  await heightDialog(page).getByRole("button", { name: "Cancelar" }).click()
  await expect(heightRow(page)).toContainText("180 cm")
  expect(updates).toEqual([])
})

test("a height that fails to save shows the error in the dialog, which stays open", async ({
  page,
}) => {
  await mockApi(page)
  await mockProfile(page, { heightCm: 180 })
  await page.route("**/api/me", (route) => route.fulfill({ status: 500 }))
  await page.goto("/settings/preferences")
  await heightRow(page).click()
  await heightDialog(page).getByRole("button", { name: "Salvar" }).click()

  await expect(heightDialog(page).getByRole("alert")).toContainText(
    "Não foi possível salvar o perfil.",
  )
  await expect(toast(page)).toHaveCount(0)
})

test("app start sends the device zone when it differs from the stored one", async ({
  page,
}) => {
  await mockApi(page)
  const updates = await mockProfile(page, { timeZone: "Pacific/Kiritimati" })
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone

  await page.goto("/settings/preferences")

  // The app renders a screen only after the sync settles.
  await expect(heightRow(page)).toBeVisible()
  expect(updates).toEqual([{ timeZone: deviceZone }])
})

test("Copiar instruções para agente copies the prompt with the origin's format page URL", async ({
  context,
  page,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"])
  await mockApi(page)
  await page.goto("/settings/data")

  await page
    .getByRole("button", { name: /^Copiar instruções para agente/ })
    .click()

  await expect(toast(page)).toHaveText("Instruções copiadas")
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    `I want to import my measurement history into Weekilo. Follow the instructions at ${webOrigin(page)}/import-format.md to convert the spreadsheet I'm about to send you into a CSV file. Extract only the data the format describes and don't invent values. Don't ask me anything during the conversion: whatever doesn't fit is left out. Give me back the file so I can import it in Settings, along with the list of what was ignored.`,
  )
})

test("a failed copy of the agent instructions shows an error toast", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: () => Promise.reject(new Error("denied")) },
    })
  })
  await mockApi(page)
  await page.goto("/settings/data")

  await page
    .getByRole("button", { name: /^Copiar instruções para agente/ })
    .click()

  await expect(failure(page)).toHaveText(
    "Não foi possível copiar as instruções",
  )
})

const aiAgentsSection = (page: Page) =>
  page.getByRole("region", { name: "Agentes de IA" })

const ACTIVE_GOAL = {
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

test("the Settings rows show what is set", async ({ page }) => {
  await mockApi(page)
  await mockProfile(page, {
    heightCm: 180,
    waterEnabled: true,
    waterTargetMl: 2600,
  })
  await page.route("**/api/goal", (route) =>
    json(route, { ...noGoal, goal: ACTIVE_GOAL }),
  )
  await page.route("**/api/tokens", (route) =>
    json(route, {
      items: [
        {
          createdAt: "2026-06-01T12:00:00.000Z",
          id: "t1",
          lastFour: "abcd",
          lastUsedAt: null,
          name: "Claude",
        },
      ],
    }),
  )
  await page.goto("/settings")

  await expect(page.getByRole("button", { name: /^Meta/ })).toContainText(
    "Perder · 72,0 kg",
  )
  await expect(page.getByRole("link", { name: /^Água/ })).toContainText(
    "2.600 ml",
  )
  await expect(page.getByRole("link", { name: /^Preferências/ })).toContainText(
    "Altura, idioma, unidades e tema",
  )
  await expect(
    page.getByRole("link", { name: /^Agentes de IA/ }),
  ).toContainText("1 token")
})

test("the Settings rows say what is off or missing", async ({ page }) => {
  await mockApi(page)
  // The stored target stays out of sight while Water is off.
  await mockProfile(page, {
    heightCm: null,
    waterEnabled: false,
    waterTargetMl: 2600,
  })
  await page.goto("/settings")

  await expect(page.getByRole("button", { name: /^Meta/ })).toContainText(
    "Definir",
  )
  await expect(page.getByRole("link", { name: /^Água/ })).toHaveText(
    "ÁguaDesativada",
  )
  await expect(page.getByRole("link", { name: /^Lembretes/ })).toContainText(
    "Desativados",
  )
  await expect(page.getByRole("link", { name: /^Preferências/ })).toContainText(
    "Informe sua altura para calcular o IMC.",
  )
  await expect(page.getByRole("link", { name: /^Agentes de IA/ })).toHaveText(
    "Agentes de IA",
  )
})

for (const [name, path] of [
  ["Água", "/settings/water"],
  ["Lembretes", "/settings/reminders"],
  ["Preferências", "/settings/preferences"],
  ["Importar e exportar", "/settings/data"],
  ["Agentes de IA", "/settings/ai-agents"],
] as const) {
  test(`${name} opens its screen, and Voltar returns to Settings`, async ({
    page,
  }) => {
    await mockApi(page)
    await page.goto("/settings")
    await page.getByRole("link", { name: new RegExp(`^${name}`) }).click()

    await expect(page).toHaveURL(path)
    await expect(page.getByRole("heading", { level: 1, name })).toBeFocused()

    await page.getByRole("link", { name: "Voltar" }).click()
    await expect(page).toHaveURL("/settings")
  })
}

test("Voltar on the containers screen returns to Água", async ({ page }) => {
  await mockApi(page)
  await mockProfile(page, { waterEnabled: true })
  await page.route("**/api/water/containers", (route) =>
    json(route, { items: [] }),
  )
  await page.goto("/settings/water/containers")
  await page.getByRole("link", { name: "Voltar" }).click()

  await expect(page).toHaveURL("/settings/water")
})

test("Agentes de IA shows the MCP URL and copies it", async ({
  context,
  page,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"])
  await mockApi(page)
  await page.goto("/settings/ai-agents")

  const section = aiAgentsSection(page)

  const mcpUrl = `${webOrigin(page)}/mcp`

  await expect(section.getByLabel("URL do servidor MCP")).toHaveValue(mcpUrl)

  await section.getByRole("button", { name: "Copiar URL" }).click()

  await expect(toast(page)).toHaveText("URL copiada.")
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(mcpUrl)
  // The confirmation is a toast, so the section keeps no reserved status line.
  await expect(section.getByRole("status")).toHaveCount(0)
})

test("a failed copy of the MCP URL shows an error toast", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: () => Promise.reject(new Error("denied")) },
    })
  })
  await mockApi(page)
  await page.goto("/settings/ai-agents")

  const section = aiAgentsSection(page)

  await section.getByRole("button", { name: "Copiar URL" }).click()

  await expect(failure(page)).toHaveText(
    "Não foi possível copiar. Selecione a URL e copie.",
  )
})

test("Como conectar shows the steps per client and copies the Claude Code command", async ({
  context,
  page,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"])
  await mockApi(page)
  await page.goto("/settings/ai-agents")
  await aiAgentsSection(page)
    .getByRole("button", { name: "Como conectar" })
    .click()

  const guide = page.getByRole("dialog", { name: "Como conectar" })
  const mcpUrl = `${webOrigin(page)}/mcp`
  const command = `claude mcp add --transport http weekilo ${mcpUrl}`

  await expect(guide.getByRole("radio", { name: "Claude.ai" })).toHaveAttribute(
    "aria-checked",
    "true",
  )
  await expect(guide).toContainText(`Em URL, use ${mcpUrl}.`)
  await expect(guide).toContainText("entre no Weekilo e permita o acesso")
  await expect(guide).toContainText("Team e Enterprise")

  await guide.getByRole("radio", { name: "ChatGPT" }).click()
  await expect(guide).toContainText(`Em URL do servidor, use ${mcpUrl}`)
  await expect(guide).toContainText("entre no Weekilo e permita o acesso")
  await expect(guide).not.toContainText("Team e Enterprise")

  await guide.getByRole("radio", { name: "Claude Code" }).click()
  await expect(guide).toContainText(command)
  await expect(guide).toContainText("entre no Weekilo e permita o acesso")
  await guide.getByRole("button", { name: "Copiar comando" }).click()
  await expect(guide.getByRole("status")).toHaveText("Comando copiado.")
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    command,
  )

  await guide.getByRole("button", { name: "Fechar" }).click()
  await expect(guide).toHaveCount(0)
  await expect(
    aiAgentsSection(page).getByRole("button", { name: "Como conectar" }),
  ).toBeFocused()
})

test("Como conectar leaves tokens to scripts and clients without sign-in", async ({
  page,
}) => {
  await mockApi(page)
  await page.goto("/settings/ai-agents")
  await aiAgentsSection(page)
    .getByRole("button", { name: "Como conectar" })
    .click()

  const guide = page.getByRole("dialog", { name: "Como conectar" })

  for (const name of ["Claude.ai", "Claude Code", "ChatGPT"]) {
    await guide.getByRole("radio", { exact: true, name }).click()

    await expect(guide.locator("p", { hasText: /token/i })).toHaveText([
      "Para um script ou um cliente sem login, crie um token e envie no cabeçalho Authorization: Bearer <token>.",
    ])
    await expect(guide.locator("ol, pre", { hasText: /token/i })).toHaveCount(0)
  }
})

test("switching clients in Como conectar clears a failed command copy", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: () => Promise.reject(new Error("denied")) },
    })
  })
  await mockApi(page)
  await page.goto("/settings/ai-agents")
  await aiAgentsSection(page)
    .getByRole("button", { name: "Como conectar" })
    .click()

  const guide = page.getByRole("dialog", { name: "Como conectar" })

  await guide.getByRole("radio", { name: "Claude Code" }).click()
  await guide.getByRole("button", { name: "Copiar comando" }).click()
  await expect(guide.getByRole("status")).toHaveText(
    "Não foi possível copiar. Selecione o comando e copie.",
  )

  await guide.getByRole("radio", { name: "Claude.ai" }).click()
  await guide.getByRole("radio", { name: "Claude Code" }).click()
  await expect(guide.getByRole("status")).toBeEmpty()
})

const fieldSwitch = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Campos do registro" })
    .getByRole("switch", { name })

test("Settings shows one row with the enabled count that opens the field switches", async ({
  page,
}) => {
  await mockApi(page)
  await mockProfile(page, { measurementFields: ["bodyFatPercentage", "notes"] })
  await page.goto("/settings")

  const row = page.getByRole("link", { name: /^Campos do registro/ })

  await expect(page.getByRole("switch", { name: "Gordura" })).toHaveCount(0)
  await expect(row).toContainText("2 de 12")

  await row.click()

  await expect(page).toHaveURL(/\/settings\/fields$/)
  await expect(
    page.getByRole("heading", { level: 1, name: "Campos do registro" }),
  ).toBeVisible()
  await expect(fieldSwitch(page, "Gordura")).toBeChecked()
})

test("the field screen has four groups and the Settings tab stays current", async ({
  page,
}) => {
  await mockApi(page)
  await mockProfile(page, {})
  await page.goto("/settings/fields")

  const region = page.getByRole("region", { name: "Campos do registro" })

  await expect(region.getByRole("heading")).toHaveText([
    "Balança",
    "Como você está",
    "Contexto",
    "Outros",
  ])
  await expect(
    page
      .getByRole("navigation", { name: "Navegação principal" })
      .getByRole("link", { name: "Ajustes" }),
  ).toHaveAttribute("aria-current", "page")
})

test("the field screen and other tabs open at the top after Settings was scrolled", async ({
  page,
}) => {
  await page.setViewportSize({ height: 500, width: 390 })
  await mockApi(page)
  await page.goto("/settings")

  const link = page.getByRole("link", { name: /^Campos do registro/ })
  const main = page.getByRole("main")
  const scrollTop = () => main.evaluate((element) => element.scrollTop)

  await expect(link).toBeVisible()
  await main.evaluate((element) => element.scrollTo(0, 40))
  expect(await scrollTop()).toBe(40)
  await link.click()

  await expect(page).toHaveURL("/settings/fields")
  await expect(
    page.getByRole("heading", { level: 1, name: "Campos do registro" }),
  ).toBeInViewport()
  expect(await scrollTop()).toBe(0)

  await main.evaluate((element) => element.scrollTo(0, 200))
  expect(await scrollTop()).toBeGreaterThan(0)
  await page.getByRole("link", { name: "Tendências" }).click()

  await expect(page).toHaveURL("/trends")
  // The URL changes before React renders the new screen, so the old scroll is still there for a moment.
  await expect.poll(scrollTop).toBe(0)
})

const settingsScrollTop = (page: Page) =>
  page.getByRole("main").evaluate((element) => element.scrollTop)

/** Opens Settings on a short phone, scrolled a little so its first rows stay in view; returns the position. */
async function openScrolledSettings(page: Page) {
  await page.setViewportSize({ height: 500, width: 390 })
  await page.goto("/settings")
  await expect(page.getByRole("button", { name: "Sair" })).toBeVisible()
  await page.getByRole("main").evaluate((element) => element.scrollTo(0, 40))
  expect(await settingsScrollTop(page)).toBe(40)

  return 40
}

test("coming back from the field screen restores the Settings position", async ({
  page,
}) => {
  await mockApi(page)

  const link = page.getByRole("link", { name: /^Campos do registro/ })
  const position = await openScrolledSettings(page)

  await link.click()
  // The URL changes before the new screen renders, and a scroll in between would be recorded as the Settings position.
  await expect(page.getByRole("link", { name: "Voltar" })).toBeVisible()
  await page.getByRole("main").evaluate((element) => element.scrollTo(0, 50))
  await page.getByRole("link", { name: "Voltar" }).click()
  await expect(page).toHaveURL("/settings")
  await expect.poll(() => settingsScrollTop(page)).toBe(position)

  // The iOS edge swipe goes back through browser history instead of the link.
  await link.click()
  await expect(page).toHaveURL("/settings/fields")
  await page.goBack()
  await expect(page).toHaveURL("/settings")
  await expect.poll(() => settingsScrollTop(page)).toBe(position)
})

test("coming back from the goal page restores the Settings position", async ({
  page,
}) => {
  await mockApi(page)
  // Registered after mockApi, so this answer takes precedence.
  await page.route("**/api/goal", (route) =>
    json(route, {
      goal: null,
      minStart: null,
      startReference: {
        bodyFatPercentage: null,
        musclePercentage: null,
        waistCm: null,
        weightKg: 76,
      },
    }),
  )

  const button = page.getByRole("button", { name: /^Meta/ })
  const position = await openScrolledSettings(page)

  await button.click()
  await expect(page).toHaveURL("/goal")
  await page.getByRole("link", { name: "Voltar" }).click()
  await expect(page).toHaveURL("/settings")
  await expect.poll(() => settingsScrollTop(page)).toBe(position)
})

test("canceling Entry opened from Settings restores the Settings position", async ({
  page,
}) => {
  await mockApi(page)
  await page.route("**/api/measurements/by-date/*", (route) =>
    json(route, recordNotFound, 404),
  )

  const position = await openScrolledSettings(page)

  await page.getByRole("link", { name: "Registrar medida" }).click()
  await expect(page).toHaveURL(/\/entry/)
  await page.getByRole("button", { name: "Cancelar" }).click()
  await expect(page).toHaveURL("/settings")
  await expect.poll(() => settingsScrollTop(page)).toBe(position)
})

test("Settings opens at the top after visiting another tab", async ({
  page,
}) => {
  await mockApi(page)
  await openScrolledSettings(page)
  await page.getByRole("link", { name: "Tendências" }).click()
  await expect(page).toHaveURL("/trends")
  await page.getByRole("link", { name: "Ajustes" }).click()

  await expect(page.getByRole("heading", { name: "Ajustes" })).toBeInViewport()
  expect(await settingsScrollTop(page)).toBe(0)
})

test("Voltar on the field screen returns to Settings with the updated count", async ({
  page,
}) => {
  await mockApi(page)
  await mockProfile(page, { measurementFields: ["bodyFatPercentage"] })
  await page.goto("/settings/fields")
  await fieldSwitch(page, "Cintura").click()
  await expect(fieldSwitch(page, "Cintura")).toBeChecked()
  await page.getByRole("link", { name: "Voltar" }).click()

  await expect(page).toHaveURL(/\/settings$/)
  await expect(page.getByRole("heading", { name: "Ajustes" })).toBeVisible()
  await expect(
    page.getByRole("link", { name: /^Campos do registro/ }),
  ).toContainText("2 de 12")
})

test("Campos do registro shows a switch per optional field and none for Peso", async ({
  page,
}) => {
  await mockApi(page)
  await mockProfile(page, { measurementFields: ["bodyFatPercentage", "notes"] })
  await page.goto("/settings/fields")

  const region = page.getByRole("region", { name: "Campos do registro" })

  await expect(region.getByRole("switch")).toHaveCount(12)
  await expect(region.getByText("Peso")).toBeVisible()
  await expect(region.getByRole("switch", { name: "Peso" })).toHaveCount(0)
  await expect(fieldSwitch(page, "Gordura")).toBeChecked()
  await expect(fieldSwitch(page, "Notas")).toBeChecked()
  await expect(fieldSwitch(page, "Músculo")).not.toBeChecked()
  await expect(fieldSwitch(page, "Cintura")).not.toBeChecked()
})

test("the body-state fields are off for a default account, in their groups", async ({
  page,
}) => {
  await mockApi(page)
  await mockProfile(page, {})
  await page.goto("/settings/fields")

  const region = page.getByRole("region", { name: "Campos do registro" })
  const text = await region.innerText()

  for (const name of [
    "Energia",
    "Álcool",
    "Dor articular",
    "Pesagem fora do padrão",
    "Doente / com sintomas",
  ]) {
    await expect(fieldSwitch(page, name)).not.toBeChecked()
  }
  await expect(fieldSwitch(page, "Disposição")).toBeChecked()
  // Como você está lists the two scales after Disposição, and Dor articular, then Contexto, then Outros.
  const order = [
    "Disposição",
    "Energia",
    "Álcool",
    "Dor articular",
    "Contexto",
    "Pesagem fora do padrão",
    "Doente / com sintomas",
    "Outros",
    "Cintura",
    "Notas",
  ].map((label) => text.lastIndexOf(label))

  expect(order).toEqual([...order].sort((a, b) => a - b))
  expect(order.every((index) => index >= 0)).toBe(true)
})

test("turning a body-state field on sends the list in canonical order", async ({
  page,
}) => {
  await mockApi(page)

  const updates = await mockProfile(page, {})

  await page.goto("/settings/fields")
  await fieldSwitch(page, "Doente / com sintomas").click()
  await fieldSwitch(page, "Energia").click()

  await expect(fieldSwitch(page, "Energia")).toBeChecked()
  expect(updates.at(-1)).toEqual({
    measurementFields: [
      "bodyFatPercentage",
      "musclePercentage",
      "restingMetabolismKcal",
      "waistCm",
      "sleepHours",
      "disposition",
      "energy",
      "sick",
      "notes",
    ],
  })
})

test("turning a field off sends the remaining list and keeps it off", async ({
  page,
}) => {
  await mockApi(page)

  const updates = await mockProfile(page, {})

  await page.goto("/settings/fields")
  await expect(fieldSwitch(page, "Gordura")).toBeChecked()
  await fieldSwitch(page, "Gordura").click()

  await expect(fieldSwitch(page, "Gordura")).not.toBeChecked()
  await expect(failure(page)).toHaveCount(0)
  expect(updates).toEqual([
    {
      measurementFields: [
        "musclePercentage",
        "restingMetabolismKcal",
        "waistCm",
        "sleepHours",
        "disposition",
        "notes",
      ],
    },
  ])

  await fieldSwitch(page, "Gordura").click()
  await expect(fieldSwitch(page, "Gordura")).toBeChecked()
})

test("a failed save reverts the switch and shows the error", async ({
  page,
}) => {
  await mockApi(page)
  await mockProfile(page, {})
  await page.route("**/api/me", (route) =>
    json(
      route,
      {
        action: "Try again.",
        code: "INTERNAL_ERROR",
        message: "Unexpected internal error.",
        name: "InternalServerError",
        statusCode: 500,
      },
      500,
    ),
  )
  await page.goto("/settings/fields")
  await fieldSwitch(page, "Cintura").click()

  await expect(failure(page)).toContainText("Erro interno inesperado.")
  await expect(fieldSwitch(page, "Cintura")).toBeChecked()
})

test("a save that never answers times out, reverts and lets the next toggle save", async ({
  page,
}) => {
  await mockApi(page)

  const updates = await mockProfile(page, {})
  let held = 0

  // The first PATCH never answers; later ones reach the profile mock.
  await page.route("**/api/me", async (route) => {
    if (held++ === 0) {
      return
    }

    await route.fallback()
  })
  await page.clock.install()
  await page.goto("/settings/fields")

  await fieldSwitch(page, "Gordura").click()
  await expect(fieldSwitch(page, "Gordura")).not.toBeChecked()
  await expect.poll(() => held).toBe(1)

  await page.clock.runFor(15_000)
  await expect(failure(page)).toContainText("Não foi possível concluir a ação.")
  await expect(fieldSwitch(page, "Gordura")).toBeChecked()

  await fieldSwitch(page, "Cintura").click()
  await expect.poll(() => updates.length).toBe(1)
  await expect(fieldSwitch(page, "Cintura")).not.toBeChecked()
  expect(updates[0]).toEqual({
    measurementFields: [
      "bodyFatPercentage",
      "musclePercentage",
      "restingMetabolismKcal",
      "sleepHours",
      "disposition",
      "notes",
    ],
  })
})

test("rapid toggles keep every change and the last save carries them all", async ({
  page,
}) => {
  await mockApi(page)

  const updates = await mockProfile(page, {})
  const releases: Array<() => void> = []

  // Holds each PATCH until released, then lets the profile mock answer it.
  await page.route("**/api/me", async (route) => {
    await new Promise<void>((resolve) => releases.push(resolve))
    await route.fallback()
  })
  await page.goto("/settings/fields")
  await expect(fieldSwitch(page, "Gordura")).toBeChecked()

  await fieldSwitch(page, "Gordura").click()
  await fieldSwitch(page, "Cintura").click()
  await expect(fieldSwitch(page, "Gordura")).not.toBeChecked()
  await expect(fieldSwitch(page, "Cintura")).not.toBeChecked()

  // Saves run in order, so the second request only leaves once the first is answered.
  await expect.poll(() => releases.length).toBe(1)
  releases[0]()
  await expect.poll(() => releases.length).toBe(2)
  await expect(fieldSwitch(page, "Gordura")).not.toBeChecked()
  await expect(fieldSwitch(page, "Cintura")).not.toBeChecked()
  releases[1]()

  await expect.poll(() => updates.length).toBe(2)
  await expect(fieldSwitch(page, "Gordura")).not.toBeChecked()
  await expect(fieldSwitch(page, "Cintura")).not.toBeChecked()
  expect(updates.at(-1)).toEqual({
    measurementFields: [
      "musclePercentage",
      "restingMetabolismKcal",
      "sleepHours",
      "disposition",
      "notes",
    ],
  })
})

const saveFailure = {
  action: "Try again.",
  code: "INTERNAL_ERROR",
  message: "Unexpected internal error.",
  name: "InternalServerError",
  statusCode: 500,
}

test("a failed toggle reverts only the switch and keeps a height saved meanwhile", async ({
  page,
}) => {
  await mockApi(page)
  await mockProfile(page, { heightCm: 180 })
  await page.route("**/api/me", (route) =>
    "measurementFields" in (route.request().postDataJSON() as object)
      ? json(route, saveFailure, 500)
      : route.fallback(),
  )
  await page.goto("/settings/preferences")

  await heightRow(page).click()

  const field = heightDialog(page).getByLabel("Altura")

  await clearHeight(field)
  await field.pressSequentially("172")
  await heightDialog(page).getByRole("button", { name: "Salvar" }).click()
  await expect(heightRow(page)).toContainText("172 cm")

  await page.getByRole("link", { name: "Voltar" }).click()
  await page.getByRole("link", { name: /^Campos do registro/ }).click()
  await fieldSwitch(page, "Cintura").click()

  await expect(failure(page)).toContainText("Erro interno inesperado.")
  await expect(fieldSwitch(page, "Cintura")).toBeChecked()
  await page.getByRole("link", { name: "Voltar" }).click()
  await page.getByRole("link", { name: /^Preferências/ }).click()
  await expect(heightRow(page)).toContainText("172 cm")
})

test("a failed toggle superseded by a later one shows no error and keeps both", async ({
  page,
}) => {
  await mockApi(page)
  await mockProfile(page, {})

  let fieldRequests = 0

  await page.route("**/api/me", async (route) => {
    fieldRequests += 1

    if (fieldRequests === 1) {
      // Lets the second click land before this request fails.
      await new Promise((resolve) => setTimeout(resolve, 300))

      return json(route, saveFailure, 500)
    }

    return route.fallback()
  })
  await page.goto("/settings/fields")

  await fieldSwitch(page, "Gordura").click()
  await fieldSwitch(page, "Cintura").click()

  await expect.poll(() => fieldRequests).toBe(2)
  await expect(fieldSwitch(page, "Gordura")).not.toBeChecked()
  await expect(fieldSwitch(page, "Cintura")).not.toBeChecked()
  await letTimePass(page, 500)
  await expect(failure(page)).toHaveCount(0)
  await expect(fieldSwitch(page, "Gordura")).not.toBeChecked()
  await expect(fieldSwitch(page, "Cintura")).not.toBeChecked()
})

async function clearHeight(input: import("@playwright/test").Locator) {
  const length = (await input.inputValue()).length

  for (let i = 0; i < length; i++) {
    await input.press("Backspace")
  }
}

test("the weight and length rows show the account's units and each sheet saves its own choice", async ({
  page,
}) => {
  await mockApi(page)
  await mockSessionLanguage(page, "en")

  const patches: unknown[] = []

  await page.route("**/api/me", (route) => {
    patches.push(route.request().postDataJSON())

    return json(route, {
      user: { ...signedInSession.user, language: "en", weightUnit: "lb" },
    })
  })
  await page.goto("/settings/preferences")

  const region = page.getByRole("region", { name: "Language & units" })

  await expect(region.getByRole("button", { name: /Weight/ })).toContainText(
    "Kilograms (kg)",
  )
  await expect(region.getByRole("button", { name: /Lengths/ })).toContainText(
    "Centimeters (cm)",
  )

  await region.getByRole("button", { name: /Weight/ }).click()
  await page.getByRole("radio", { name: "Pounds (lb)" }).click()

  await expect(region.getByRole("button", { name: /Weight/ })).toContainText(
    "Pounds (lb)",
  )
  expect(patches).toEqual([{ weightUnit: "lb" }])
})

test("the height sheet takes feet and inches for an account in inches", async ({
  page,
}) => {
  await mockApi(page)
  await mockSessionLanguage(page, "en")

  const patches: unknown[] = []

  await page.route("**/api/auth/session", (route) =>
    json(route, {
      user: {
        ...signedInSession.user,
        heightCm: 175,
        language: "en",
        lengthUnit: "in",
      },
    }),
  )
  await page.route("**/api/me", (route) => {
    patches.push(route.request().postDataJSON())

    return json(route, {
      user: {
        ...signedInSession.user,
        heightCm: 152,
        language: "en",
        lengthUnit: "in",
      },
    })
  })
  await page.goto("/settings/preferences")

  await expect(page.getByRole("button", { name: /Height/ })).toContainText(
    "5′ 9″",
  )
  await page.getByRole("button", { name: /Height/ }).click()
  await expect(
    page.getByRole("textbox", { name: "Height", exact: true }),
  ).toHaveValue("5")
  await expect(
    page.getByRole("textbox", { name: "Height, inches" }),
  ).toHaveValue("9")

  const inches = page.getByRole("textbox", { name: "Height, inches" })

  await inches.press("End")
  await inches.press("Backspace")
  await page.getByRole("button", { name: "Save" }).click()

  await expect.poll(() => patches).toEqual([{ heightCm: 152 }])
})

test("every field on the field screen has an icon", async ({ page }) => {
  await mockApi(page)
  await mockProfile(page, {})
  await page.goto("/settings/fields")

  const region = page.getByRole("region", { name: "Campos do registro" })

  await expect(region.getByRole("switch")).toHaveCount(12)
  // The twelve optional fields and weight.
  await expect(region.locator("[data-metric-icon]")).toHaveCount(13)
})
