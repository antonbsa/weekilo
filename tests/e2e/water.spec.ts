import type { WaterLog } from "../../contracts/water"
import {
  emptyWeek,
  expect,
  noGoal,
  type Page,
  type Route,
  signedInEnglishSession,
  test,
} from "./fixtures"

const containers = [
  { capacityMl: 500, id: "c1", isDefault: true, name: "Bottle" },
  { capacityMl: 250, id: "c2", isDefault: false, name: "Glass" },
]

type Log = Pick<WaterLog, "amountMl" | "id"> & Partial<WaterLog>

const toWaterLog = (log: Log): WaterLog => ({
  date: "2026-06-12",
  loggedAt: "2026-06-12T11:00:00.000Z",
  ...log,
})

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({
    body: JSON.stringify(body),
    contentType: "application/json",
    status,
  })
}

/** A refusal in the server's error shape. */
function refuse(route: Route, code: string) {
  return json(
    route,
    { action: "", code, message: "", name: "ValidationError", statusCode: 400 },
    400,
  )
}

/** A stateful water API: `logs` and `user` are what the server holds, `failWrites` makes every log write answer 500, `loseResponses` stores a log but drops the answer, and log writes wait for `writeGate`. */
async function mockApi(page: Page, waterEnabled = true) {
  const server = {
    failWrites: false,
    logs: [] as Log[],
    loseResponses: false,
    writeGate: Promise.resolve(),
    user: {
      ...signedInEnglishSession.user,
      waterEnabled,
      waterStopTime: waterEnabled ? "21:00" : null,
      waterTargetMl: waterEnabled ? 2800 : null,
    },
  }
  await page.route("**/api/auth/session", (route) =>
    json(route, { user: server.user }),
  )
  await page.route("**/api/tokens", (route) => json(route, { items: [] }))
  await page.route("**/api/goal", (route) => json(route, noGoal))
  await page.route("**/api/measurements?*", (route) =>
    json(route, { items: [] }),
  )
  await page.route("**/api/dashboard/weekly", (route) =>
    json(route, {
      current: emptyWeek,
      previous: { ...emptyWeek, isCurrentWeek: false, isPartialWeek: false },
    }),
  )
  await page.route("**/api/water/containers", (route) =>
    json(route, { items: containers }),
  )
  await page.route("**/api/water/today", (route) =>
    json(route, {
      date: "2026-06-12",
      logs: server.logs.map(toWaterLog),
      totalMl: server.logs.reduce((total, log) => total + log.amountMl, 0),
    }),
  )
  await page.route("**/api/water/logs/*", async (route) => {
    const request = route.request()
    const id = request.url().split("/").at(-1) ?? ""

    await server.writeGate

    if (server.failWrites) {
      return route.fulfill({ status: 500 })
    }

    if (request.method() === "DELETE") {
      server.logs = server.logs.filter((log) => log.id !== id)

      return json(route, { ok: true })
    }

    const log = { ...(request.postDataJSON() as { amountMl: number }), id }

    server.logs.push(log)

    return server.loseResponses
      ? route.abort()
      : json(route, { log: toWaterLog(log) })
  })

  return server
}

const card = (page: Page) => page.locator('[data-slot="water-card"]')
const toast = (page: Page) => page.locator('[data-slot="toast"]')
const amountForm = (page: Page) =>
  page.getByRole("dialog", { name: "Other amount" })
const amounts = (logs: Log[]) => logs.map((log) => log.amountMl)

async function openAmount(page: Page) {
  await page.getByRole("button", { name: "Add another amount" }).click()
}

test("the default container logs its capacity, and Undo deletes only that log", async ({
  page,
}) => {
  const server = await mockApi(page)

  server.logs = [{ amountMl: 300, id: "earlier" }]
  await page.goto("/")
  await page.getByRole("button", { name: "Add Bottle, 500 ml" }).click()

  await expect(toast(page)).toContainText("Bottle · 500 ml logged")
  await expect(card(page)).toContainText(/(?<!\d)800 of 2,800 ml/)
  expect(amounts(server.logs)).toEqual([300, 500])

  await toast(page).getByRole("button", { name: "Undo" }).click()

  await expect(card(page)).toContainText(/(?<!\d)300 of 2,800 ml/)
  expect(server.logs).toEqual([{ amountMl: 300, id: "earlier" }])
})

test("another container logs from the sheet, and any other amount from its form", async ({
  page,
}) => {
  const server = await mockApi(page)

  await page.goto("/")
  await page.getByRole("button", { name: "Other containers" }).click()
  await page.getByRole("button", { name: /^Glass/ }).click()
  await expect(toast(page)).toContainText("Glass · 250 ml logged")

  await openAmount(page)
  await amountForm(page).getByRole("button", { name: "Add" }).click()
  await expect(amountForm(page).getByRole("alert")).toHaveText(
    "Enter 10 to 3,000 ml.",
  )
  await amountForm(page).getByLabel("Other amount").pressSequentially("100")
  await amountForm(page).getByRole("button", { name: "Add" }).click()

  await expect(amountForm(page)).toBeHidden()
  await expect(toast(page)).toContainText("Logged 100 ml")
  await expect(card(page)).toContainText(/(?<!\d)350 of 2,800 ml/)
  expect(
    server.logs.map(({ amountMl, containerName }) => [amountMl, containerName]),
  ).toEqual([
    [250, "Glass"],
    [100, null],
  ])
})

const logList = (page: Page) =>
  page.getByRole("dialog", { name: "Water today" })
const openLogs = (page: Page) =>
  page.getByRole("button", { name: /see today's logs$/ }).click()

/** Two containers of the same size, an amount typed by hand and a removal made before the list existed. */
const sameSizeLogs: Log[] = [
  { amountMl: 500, id: "typed", loggedAt: at(8, 5) },
  {
    amountMl: 250,
    containerName: "Glass",
    id: "glass",
    loggedAt: at(9, 40),
  },
  { amountMl: -100, id: "removal", loggedAt: at(11, 0) },
  {
    amountMl: 250,
    containerName: "Coffee",
    id: "coffee",
    loggedAt: at(16, 10),
  },
]

function at(hours: number, minutes: number) {
  return new Date(2026, 5, 12, hours, minutes).toISOString()
}

test("the card opens today's logs, which tell containers of the same size apart", async ({
  page,
}) => {
  const server = await mockApi(page)

  server.logs = sameSizeLogs
  await page.goto("/")
  await openLogs(page)

  await expect(logList(page).getByRole("listitem")).toHaveText([
    "Coffee16:10250 ml",
    "Other amount11:00-100 ml",
    "Glass09:40250 ml",
    "Other amount08:05500 ml",
  ])
})

test("logs of a container in the same minute share a row, which deletes one at a time", async ({
  page,
}) => {
  const server = await mockApi(page)
  const glass = { amountMl: 250, containerName: "Glass", loggedAt: at(9, 40) }

  server.logs = ["a", "b", "c"].map((id) => ({ ...glass, id }))
  await page.goto("/")
  await openLogs(page)

  const rows = logList(page).getByRole("listitem")

  await expect(rows).toHaveText(["Glass×309:40750 ml"])

  await rows
    .getByRole("button", { name: "Delete Glass, 250 ml, 09:40" })
    .click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Delete" })
    .click()

  await expect(rows).toHaveText(["Glass×209:40500 ml"])
  expect(server.logs).toHaveLength(2)
})

test("on a wide screen the list closes from its corner, with no Done", async ({
  page,
}) => {
  const server = await mockApi(page)

  server.logs = sameSizeLogs
  await page.setViewportSize({ height: 720, width: 1280 })
  await page.goto("/")
  await openLogs(page)

  await expect(logList(page).getByRole("button", { name: "Done" })).toHaveCount(
    0,
  )
  await logList(page).getByRole("button", { name: "Close" }).click()
  await expect(logList(page)).toHaveCount(0)
})

test("a tap anywhere on the card but its row of actions opens the list", async ({
  page,
}) => {
  await mockApi(page)
  await page.goto("/")

  const total = card(page).getByText("of 2,800 ml")
  const pace = card(page).locator('[data-slot="water-pace"]')
  const glass = card(page).locator('[data-slot="water-glass"]')

  await expect(total).toBeVisible()

  for (const target of [total, pace, glass]) {
    const box = await target.boundingBox()

    if (!box) {
      throw new Error("The card is not drawn")
    }

    // By position, since the button that opens the list lies over them.
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await expect(logList(page)).toBeVisible()
    await logList(page).getByRole("button", { name: "Done" }).click()
    await expect(logList(page)).toHaveCount(0)
  }

  const drop = await card(page)
    .getByRole("button", { name: "Add another amount" })
    .boundingBox()

  if (!drop) {
    throw new Error("The buttons are not drawn")
  }

  // The gap between the buttons, where a missed tap lands.
  await page.mouse.click(drop.x + drop.width + 4, drop.y + drop.height / 2)
  await openAmount(page)
  await expect(amountForm(page)).toBeVisible()
  await expect(logList(page)).toHaveCount(0)
})

for (const language of ["en", "pt-BR", "es"] as const) {
  test(`the title row fits the card on a 320 px screen in ${language}`, async ({
    page,
  }) => {
    const server = await mockApi(page)

    server.user.language = language
    await page.setViewportSize({ height: 640, width: 320 })
    await page.goto("/")

    const ideal = await card(page)
      .getByText(/^Ideal/)
      .boundingBox()
    const actions = await card(page)
      .getByRole("button", { name: /Bottle/ })
      .locator("..")
      .boundingBox()

    if (!ideal || !actions) {
      throw new Error("The card is not drawn")
    }

    expect(ideal.x + ideal.width).toBeLessThanOrEqual(
      actions.x + actions.width + 0.5,
    )
  })
}

test("deleting a log asks first and removes only that one", async ({
  page,
}) => {
  const server = await mockApi(page)
  const confirm = page.getByRole("alertdialog")
  const deleteCoffee = logList(page).getByRole("button", {
    name: "Delete Coffee, 250 ml, 16:10",
  })

  server.logs = sameSizeLogs
  await page.goto("/")
  await openLogs(page)

  await deleteCoffee.click()
  await expect(confirm).toContainText("Coffee · 250 ml, 16:10")
  await confirm.getByRole("button", { name: "Cancel" }).click()
  await expect(confirm).toHaveCount(0)
  await expect(logList(page).getByRole("listitem")).toHaveCount(4)

  await deleteCoffee.click()
  await confirm.getByRole("button", { name: "Delete" }).click()

  await expect(confirm).toHaveCount(0)
  await expect(logList(page).getByRole("listitem")).toHaveCount(3)
  await expect(logList(page)).toContainText("650 ml")
  expect(server.logs.map(({ id }) => id)).toEqual(["typed", "glass", "removal"])

  // The deleted row held the focus, and the keyboard still closes the sheet.
  await page.keyboard.press("Escape")
  await expect(logList(page)).toHaveCount(0)
  await expect(card(page)).toContainText(/(?<!\d)650 of 2,800 ml/)
})

test("a deletion that fails keeps the log and says so in the list", async ({
  page,
}) => {
  const server = await mockApi(page)

  server.logs = sameSizeLogs
  server.failWrites = true
  await page.goto("/")
  await openLogs(page)
  await logList(page)
    .getByRole("button", { name: /^Delete Glass/ })
    .click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Delete" })
    .click()

  await expect(logList(page).getByRole("alert")).toContainText(
    "Could not save water.",
  )
  await expect(logList(page).getByRole("listitem")).toHaveCount(4)

  await logList(page).getByRole("button", { name: "Done" }).click()
  await openLogs(page)
  await expect(logList(page).getByRole("alert")).toHaveCount(0)
})

test("a day with nothing logged says so in the list", async ({ page }) => {
  await mockApi(page)
  await page.goto("/")
  await openLogs(page)

  await expect(logList(page)).toContainText("Nothing logged today.")
})

test("a log whose answer is lost counts as logged when today's water has it", async ({
  page,
}) => {
  const server = await mockApi(page)

  server.loseResponses = true
  await page.goto("/")
  await page.getByRole("button", { name: "Add Bottle, 500 ml" }).click()

  await expect(toast(page)).toContainText("Bottle · 500 ml logged")
  await expect(card(page)).toContainText(/(?<!\d)500 of 2,800 ml/)

  await toast(page).getByRole("button", { name: "Undo" }).click()

  await expect(card(page)).toContainText(/(?<!\d)0 of 2,800 ml/)
  await expect.poll(() => server.logs).toEqual([])
})

test("a failed log still refreshes today's water", async ({ page }) => {
  const server = await mockApi(page)

  await page.goto("/")
  await expect(card(page)).toContainText(/(?<!\d)0 of 2,800 ml/)

  server.failWrites = true
  server.logs = [{ amountMl: 700, id: "other-device" }]
  await page.getByRole("button", { name: "Add Bottle, 500 ml" }).click()

  await expect(toast(page)).toContainText("Could not save water.")
  await expect(card(page)).toContainText(/(?<!\d)700 of 2,800 ml/)
})

test("activating a container twice at once logs it once", async ({ page }) => {
  const server = await mockApi(page)

  await page.goto("/")
  await page.getByRole("button", { name: "Other containers" }).click()
  await page
    .getByRole("button", { name: /^Glass/ })
    .evaluate((row: HTMLButtonElement) => {
      row.click()
      row.click()
    })

  await expect(card(page)).toContainText(/(?<!\d)250 of 2,800 ml/)
  expect(amounts(server.logs)).toEqual([250])
})

test("the containers sheet takes no more input while it slides out", async ({
  page,
}) => {
  await mockApi(page)
  await page.goto("/")
  // Slow enough to look at the sheet mid-slide.
  await page.addStyleTag({
    content:
      '[data-slot="sheet-content"][data-state="closed"] { animation-duration: 3s !important; }',
  })
  await page.getByRole("button", { name: "Other containers" }).click()
  await page.getByRole("button", { name: /^Glass/ }).click()

  const sheet = page.locator('[data-slot="sheet-content"]')

  await expect(sheet).toHaveAttribute("data-state", "closed")
  await expect(sheet).toHaveAttribute("inert")
  await expect(sheet).toHaveCount(0)
})

test("an amount that fails after leaving Home shows its error", async ({
  page,
}) => {
  const server = await mockApi(page)
  let release = () => {}

  server.failWrites = true
  server.writeGate = new Promise((resolve) => {
    release = resolve
  })
  // Tabs replace each other in the history, so Home needs a deeper screen behind it for the browser's Back.
  await page.goto("/settings/water")
  await page.getByRole("link", { name: /^Containers/ }).click()
  await page.getByRole("link", { name: "Home" }).click()
  await openAmount(page)
  await amountForm(page).getByLabel("Other amount").pressSequentially("300")

  const sent = page.waitForRequest("**/api/water/logs/*")

  await amountForm(page).getByRole("button", { name: "Add" }).click()
  await sent
  await page.goBack()
  await expect(amountForm(page)).toBeHidden()
  release()

  await expect(toast(page)).toContainText("Could not save water.")
})

test("a failed Undo shows its error after leaving Home", async ({ page }) => {
  const server = await mockApi(page)

  await page.goto("/")
  await page.getByRole("button", { name: "Add Bottle, 500 ml" }).click()
  await expect(toast(page)).toContainText("Bottle · 500 ml logged")
  await page.getByRole("link", { name: "Settings" }).click()
  await page.getByRole("link", { name: /^Water/ }).click()
  await expect(page.getByRole("switch", { name: "Track water" })).toBeVisible()

  server.failWrites = true
  await toast(page).getByRole("button", { name: "Undo" }).click()

  await expect(toast(page)).toContainText("Could not save water.")
  expect(amounts(server.logs)).toEqual([500])
})

test("returning to the app refreshes today's water", async ({ page }) => {
  const server = await mockApi(page)

  await page.goto("/")
  await expect(card(page)).toContainText(/(?<!\d)0 of 2,800 ml/)

  server.logs = [{ amountMl: 700, id: "other-device" }]
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))

  await expect(card(page)).toContainText(/(?<!\d)700 of 2,800 ml/)
})

test("returning to the app brings the pace to the current time", async ({
  page,
}) => {
  const server = await mockApi(page)
  const pace = page.locator('[data-slot="water-pace"]')

  server.logs = [{ amountMl: 300, id: "log" }]
  await page.clock.install({ time: new Date(2026, 5, 12, 8) })
  await page.goto("/")
  await expect(pace).toHaveText("On pace")

  // The system time moves without running timers, like an app frozen in the background.
  await page.clock.setSystemTime(new Date(2026, 5, 12, 14))
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))

  await expect(pace).toHaveText("1,100 ml behind pace")
})

// Window 07:00 to 21:00 and target 2,800 ml: 200 ml expected per hour.
for (const [when, hour, totalMl, state, text] of [
  ["mid-window with enough water", 12, 1000, "on_pace", "On pace"],
  ["mid-window short of water", 12, 400, "behind", "600 ml behind pace"],
  ["once the target is met", 12, 2800, "reached", "Target reached"],
] as const) {
  test(`the pace ${when} reads "${text}"`, async ({ page }) => {
    const server = await mockApi(page)

    server.logs = [{ amountMl: totalMl, id: "log" }]
    await page.clock.setFixedTime(new Date(2026, 5, 12, hour))
    await page.goto("/")

    const pace = page.locator('[data-slot="water-pace"]')

    await expect(pace).toHaveAttribute("data-state", state)
    await expect(pace).toHaveText(text)
  })
}

test("with Water off Home has no card, and turning it on in Settings shows its rows", async ({
  page,
}) => {
  const server = await mockApi(page, false)

  await page.route("**/api/me", (route) => {
    Object.assign(server.user, route.request().postDataJSON(), {
      waterStopTime: "21:00",
      waterTargetMl: 2500,
    })

    return json(route, { user: server.user })
  })
  await page.goto("/")
  await expect(page.locator('[data-slot="card"]').first()).toBeVisible()
  await expect(card(page)).toHaveCount(0)

  await page.getByRole("link", { name: "Settings" }).click()
  await page.getByRole("link", { name: /^Water/ }).click()

  const target = page.getByRole("button", { name: /^Daily target/ })

  await expect(target).toBeHidden()
  await page.getByRole("switch", { name: "Track water" }).click()

  await expect(target).toContainText("2,500 ml")
  await expect(
    page.getByRole("button", { name: /^Stop drinking at/ }),
  ).toContainText("21:00")
  await expect(page.getByRole("link", { name: /^Containers/ })).toContainText(
    "Bottle",
  )
})

test("Suggest fills the target without saving it", async ({ page }) => {
  await mockApi(page)
  await page.goto("/settings/water")
  await page.getByRole("button", { name: /^Daily target/ }).click()

  const form = page.getByRole("dialog", { name: "Daily target" })

  await form.getByRole("button", { name: "Suggest" }).click()
  await expect(form.getByLabel("Daily target")).toHaveValue(/^2,?500$/)
  await form.getByRole("button", { name: "Cancel" }).click()

  await expect(
    page.getByRole("button", { name: /^Daily target/ }),
  ).toContainText("2,800 ml")
})

test("a refused stop time shows the reason next to the field", async ({
  page,
}) => {
  await mockApi(page)
  await page.route("**/api/me", (route) =>
    refuse(route, "INVALID_WATER_WINDOW"),
  )
  await page.goto("/settings/water")
  await page.getByRole("button", { name: /^Stop drinking at/ }).click()

  const form = page.getByRole("dialog", { name: "Stop drinking at" })

  await form.getByLabel("Stop drinking at").fill("06:00")
  await form.getByRole("button", { name: "Save" }).click()

  await expect(form.getByRole("alert")).toContainText(
    "The stop time must be after the weigh-in time.",
  )
})

test("containers that fail to load show the error, not an empty list", async ({
  page,
}) => {
  await mockApi(page)
  await page.route("**/api/water/containers", (route) =>
    route.fulfill({ status: 500 }),
  )
  await page.goto("/settings/water/containers")

  await expect(page.getByRole("alert")).toContainText("Could not load water.")
  await expect(page.getByRole("button", { name: "Add container" })).toBeHidden()

  await page.unroute("**/api/water/containers")
  await page.route("**/api/water/containers", (route) =>
    json(route, { items: containers }),
  )
  await page.getByRole("button", { name: "Try again" }).click()
  await expect(
    page.getByRole("button", { name: "Add container" }),
  ).toBeVisible()
})

test("a water card that fails to load offers Try again at the loaded height", async ({
  page,
}) => {
  await mockApi(page)

  let failing = true

  await page.route("**/api/water/today", (route) =>
    failing ? route.fulfill({ status: 500 }) : route.fallback(),
  )
  await page.goto("/")

  await expect(card(page).getByRole("alert")).toHaveText(
    "Could not load water.",
    { timeout: 15_000 },
  )
  await expect(card(page).locator('[data-slot="skeleton"]')).toHaveCount(0)
  const failed = await card(page).boundingBox()

  failing = false
  await card(page).getByRole("button", { name: "Try again" }).click()
  await expect(
    card(page).getByRole("button", { name: "Add another amount" }),
  ).toBeVisible()
  expect((await card(page).boundingBox())!.height).toBe(failed!.height)
})

test.describe("on a phone", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { height: 844, width: 390 },
  })

  test("a failed amount shows its error in the sheet, which stays open", async ({
    page,
  }) => {
    const server = await mockApi(page)

    server.failWrites = true
    await page.goto("/")
    await openAmount(page)
    await amountForm(page).getByLabel("Other amount").pressSequentially("300")
    await amountForm(page).getByRole("button", { name: "Add" }).click()

    await expect(amountForm(page).getByRole("alert")).toContainText(
      "Could not save water.",
    )
    await expect(toast(page)).toHaveCount(0)

    // Reopening starts clean.
    await amountForm(page).getByRole("button", { name: "Cancel" }).click()
    await expect(amountForm(page)).toBeHidden()
    await openAmount(page)
    await expect(amountForm(page).getByLabel("Other amount")).toHaveValue("")
    await expect(amountForm(page).getByRole("alert")).toHaveCount(0)
  })

  test("a form keeps its content while it slides out, but takes no more input", async ({
    page,
  }) => {
    await mockApi(page)
    await page.goto("/settings/water/containers")
    // Slow enough to look at the sheet mid-slide.
    await page.addStyleTag({
      content:
        '[data-slot="form-sheet-content"][data-state="closed"] { animation-duration: 3s !important; }',
    })
    await page.getByRole("button", { name: /^Glass/ }).click()

    const sheet = page.locator('[data-slot="form-sheet-content"]')

    await sheet.getByRole("button", { name: "Cancel" }).click()

    await expect(sheet).toHaveAttribute("data-state", "closed")
    await expect(sheet).toHaveAttribute("inert")
    await expect(sheet).toContainText("Edit container")
    await expect(sheet.locator("#field-container-name")).toHaveValue("Glass")
    await expect(sheet).toHaveCount(0)
  })
})

test("the loading card shows a placeholder for each line and keeps the loaded card's height", async ({
  page,
}) => {
  await mockApi(page)

  let answer = () => {}
  const gate = new Promise<void>((resolve) => {
    answer = resolve
  })

  await page.route("**/api/water/today", async (route) => {
    await gate
    await route.fallback()
  })
  await page.goto("/")

  const skeletons = card(page).locator('[data-slot="skeleton"]')

  // "Ideal now", the total, the pace and the two buttons.
  await expect(skeletons).toHaveCount(5)

  for (const skeleton of await skeletons.all()) {
    await expect(skeleton).toBeVisible()
  }

  const loading = await card(page).boundingBox()

  answer()
  await expect(card(page)).toContainText("of 2,800 ml")

  const loaded = await card(page).boundingBox()

  expect(loading?.height).toBe(loaded?.height)
})

test("Undo of a drink already removed elsewhere counts as done", async ({
  page,
}) => {
  const server = await mockApi(page)

  await page.goto("/")
  await page.getByRole("button", { name: "Add Bottle, 500 ml" }).click()
  await expect(toast(page)).toContainText("Bottle · 500 ml logged")

  server.logs = []
  await page.route("**/api/water/logs/*", (route) =>
    json(
      route,
      {
        action: "",
        code: "WATER_LOG_NOT_FOUND",
        message: "",
        name: "NotFoundError",
        statusCode: 404,
      },
      404,
    ),
  )
  await toast(page).getByRole("button", { name: "Undo" }).click()

  await expect(card(page)).toContainText(/(?<!\d)0 of 2,800 ml/)
  await expect(page.getByText("Water log not found.")).toHaveCount(0)
})
