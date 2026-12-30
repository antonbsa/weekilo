import type { SessionUser } from "../../../contracts/auth"
import type { Goal } from "../../../contracts/goals"
import type { Measurement } from "../../../contracts/measurements"
import type { TrendPoint } from "../../../contracts/trends"
import { addDays } from "../../../domain/date"
import { compareWeeks } from "../../../domain/week-comparison"
import {
  expect,
  type Locator,
  type Page,
  recordNotFound,
  type Route,
  signedInEnglishSession,
  test,
} from "../fixtures"
import { animationsEnd, letTimePass } from "../waits"
import { openEntry } from "../open-entry"

const NARROW = { height: 720, width: 1023 }
const WIDE = { height: 720, width: 1024 }
const WIDER = { height: 720, width: 1280 }

// A Friday; its week is Nov 9–15 and the one before Nov 2–8.
const TODAY = "2026-11-13"
const NO_WAIST_DAY = "2026-11-12"
const PAIN_DAY = "2026-11-10"
const FIELDS: SessionUser["measurementFields"] = [
  "bodyFatPercentage",
  "musclePercentage",
  "waistCm",
  "sleepHours",
  "disposition",
  "energy",
  "alcohol",
  "jointPain",
  "offProtocol",
  "sick",
]

function record(date: string, overrides: Partial<Measurement> = {}) {
  return {
    alcohol: null,
    bodyFatPercentage: null,
    createdAt: `${date}T12:00:00.000Z`,
    date,
    disposition: null,
    energy: null,
    id: date,
    jointPain: {},
    musclePercentage: null,
    notes: null,
    offProtocol: null,
    restingMetabolismKcal: null,
    sick: null,
    sleepHours: null,
    updatedAt: `${date}T12:00:00.000Z`,
    waistCm: null,
    weightKg: 76,
    ...overrides,
  } satisfies Measurement
}

/** A record on two days of every three for 240 days, losing weight. */
const RECORDS = Array.from({ length: 240 }, (_, index) => ({
  date: addDays(TODAY, index - 239),
  index,
}))
  .filter(({ index }) => index % 3 !== 0)
  .map(({ date, index }) =>
    record(date, {
      alcohol: index % 7 === 0 ? 2 : 0,
      bodyFatPercentage: 24 - index / 60,
      disposition: (index % 5) + 1,
      energy: 3,
      jointPain:
        date === PAIN_DAY
          ? { kneeRight: 4, shoulderLeft: 2 }
          : date === "2026-10-16"
            ? { kneeRight: 1 }
            : {},
      musclePercentage: 39 + index / 120,
      offProtocol: date === "2026-10-20" ? true : null,
      sleepHours: 7 + (index % 3) / 2,
      waistCm: date === NO_WAIST_DAY ? null : 90 - index / 50,
      weightKg: Math.round((82 - index / 40) * 10) / 10,
    }),
  )

const GOAL: Goal = {
  deadline: "2027-03-31",
  endDate: null,
  id: "g1",
  startBodyFatPercentage: null,
  startDate: "2026-10-01",
  startMusclePercentage: null,
  startWaistCm: null,
  startWeightKg: 77,
  targetBodyFatPercentage: null,
  targetMusclePercentage: null,
  targetWaistCm: null,
  targetWeightKg: 72,
  toleranceKg: null,
  type: "lose",
  weeklyRateKg: null,
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({
    body: JSON.stringify(body),
    contentType: "application/json",
    status,
  })

const toTrendPoint = (item: Measurement): TrendPoint => ({
  alcohol: item.alcohol,
  bmi: null,
  bodyFatPercentage: item.bodyFatPercentage,
  date: item.date,
  disposition: item.disposition,
  energy: item.energy,
  jointPain: item.jointPain,
  musclePercentage: item.musclePercentage,
  offProtocol: item.offProtocol,
  restingMetabolismKcal: item.restingMetabolismKcal,
  sick: item.sick,
  sleepHours: item.sleepHours,
  waistCm: item.waistCm,
  weightKg: item.weightKg,
})

type Mocks = {
  goal?: Goal | null
  /** Holds the week and the trends until it resolves. */
  hold?: Promise<void>
  records?: Measurement[]
  trendsStatuses?: number[]
  waterEnabled?: boolean
  waterMl?: number
}

/** Every answer comes from the same records, as from the API. */
async function mockHome(
  page: Page,
  {
    goal = GOAL,
    hold,
    records = RECORDS,
    trendsStatuses = [],
    waterEnabled,
    waterMl = 0,
  }: Mocks = {},
) {
  const statuses = [...trendsStatuses]
  const listed = records.map((item) => ({
    ...item,
    derived: { bmi: null, bodyFatKg: null, muscleKg: null },
  }))

  await page.clock.setFixedTime(new Date(2026, 10, 13, 12))
  await page.route("**/api/auth/session", (route) =>
    json(route, {
      user: {
        ...signedInEnglishSession.user,
        measurementFields: FIELDS,
        ...(waterEnabled && {
          waterEnabled,
          waterStopTime: "22:00",
          waterTargetMl: 2000,
        }),
      },
    }),
  )
  await page.route("**/api/trends", async (route) => {
    await hold

    const status = statuses.shift() ?? 200

    return status === 200
      ? json(route, { points: records.map(toTrendPoint) })
      : route.fulfill({ status })
  })
  await page.route("**/api/dashboard/weekly", async (route) => {
    await hold

    const { current, previous } = compareWeeks(records, {
      currentDate: TODAY,
      heightCm: 180,
    })

    return json(route, { current, previous })
  })
  await page.route("**/api/goal", (route) =>
    json(route, {
      goal,
      minStart: null,
      startReference: {
        bodyFatPercentage: null,
        musclePercentage: null,
        waistCm: null,
        weightKg: null,
      },
    }),
  )
  await page.route("**/api/goals", (route) =>
    json(route, { items: goal ? [goal] : [] }),
  )
  await page.route("**/api/measurements?*", (route) =>
    json(route, { items: listed.slice(-7).reverse() }),
  )
  await page.route("**/api/measurements/by-date/*", (route) =>
    route.request().method() === "PUT"
      ? route.abort("internetdisconnected")
      : json(route, recordNotFound, 404),
  )
  await page.route("**/api/water/containers", (route) =>
    json(route, {
      items: [{ capacityMl: 500, id: "c1", isDefault: true, name: "Bottle" }],
    }),
  )
  await page.route("**/api/water/today", (route) =>
    json(route, { date: TODAY, logs: [], totalMl: waterMl }),
  )
}

const card = (page: Page) => page.getByRole("region", { name: "This week" })
const track = (page: Page, key: string) => page.locator(`[data-track="${key}"]`)
const header = (page: Page, key: string) =>
  track(page, key).locator("button[aria-expanded]").first()
const chart = (page: Page, key: string) =>
  track(page, key).locator("[data-track-chart]")
const rail = (page: Page) =>
  page.getByRole("slider", { name: "Day on the charts" })
const pointedDay = (page: Page) => page.getByTestId("pointed-day")
const period = (page: Page, name: string) =>
  page.getByRole("radiogroup", { name: "Period" }).getByRole("radio", { name })
const isOpen = (page: Page, key: string) =>
  expect(header(page, key)).toHaveAttribute("aria-expanded", "true")

/** Opens Home and waits for the charts. */
async function openHome(page: Page, path = "/") {
  await page.goto(path)
  await expect(page.getByTestId("metric-track-chart").first()).toBeVisible()
}

const METRICS = [
  "weightKg",
  "bodyFatPercentage",
  "musclePercentage",
  "waistCm",
  "sleepHours",
  "disposition",
  "energy",
]
const EVENTS = ["alcohol", "jointPain", "offProtocol", "sick"]

for (const size of [WIDE, WIDER]) {
  test.describe(`at ${size.width}px`, () => {
    test.use({ viewport: size })

    test("the card has one row per metric beside its chart, without scrolling sideways", async ({
      page,
    }) => {
      await mockHome(page, { waterEnabled: true })
      await openHome(page)

      expect(
        await page
          .locator("[data-track]")
          .evaluateAll((rows) =>
            rows.map((row) => row.getAttribute("data-track")),
          ),
      ).toEqual([...METRICS, ...EVENTS])
      await expect(period(page, "90d")).toBeChecked()

      const overview = await page
        .getByRole("region", { name: "Last 7 days" })
        .boundingBox()
      const water = await page.locator('[data-slot="water-card"]').boundingBox()

      expect(water?.y).toBe(overview?.y)
      expect(water?.height).toBe(overview?.height)
      expect(water?.x).toBeGreaterThan(overview?.x ?? Infinity)
      expect(
        await page
          .getByRole("main")
          .evaluate((main) => main.scrollWidth - main.clientWidth),
      ).toBe(0)
    })

    test("the overview takes the full width with Water off", async ({
      page,
    }) => {
      await mockHome(page)
      await openHome(page)

      const overview = await page
        .getByRole("region", { name: "Last 7 days" })
        .boundingBox()
      const week = await card(page).boundingBox()

      expect(overview?.x).toBe(week?.x)
      expect(overview?.width).toBe(week?.width)
    })

    test("bands mark the current week and the previous one", async ({
      page,
    }) => {
      await mockHome(page)
      await openHome(page)
      await rail(page).focus()

      /** The band under the day pointed at: 0 for the previous week, 1 for the current one, -1 for none. */
      const bandOfDay = () =>
        chart(page, "weightKg").evaluate((element) => {
          const x = Number(
            element
              .querySelector('[data-testid="day-mark"]')
              ?.getAttribute("x1"),
          )

          return [
            ...element.querySelectorAll('[data-testid="week-band"]'),
          ].findIndex((band) => {
            const left = Number(band.getAttribute("x"))

            return x > left && x < left + Number(band.getAttribute("width"))
          })
        })

      await expect(
        chart(page, "weightKg").getByTestId("week-band"),
      ).toHaveCount(2)

      // The recorded days around both Mondays, Nov 9 and Nov 2.
      for (const [day, band] of [
        ["Fri, Nov 13", 1],
        ["Thu, Nov 12", 1],
        ["Tue, Nov 10", 1],
        ["Mon, Nov 9", 1],
        ["Sat, Nov 7", 0],
        ["Fri, Nov 6", 0],
        ["Wed, Nov 4", 0],
        ["Tue, Nov 3", 0],
        ["Sun, Nov 1", -1],
      ] as const) {
        await page.keyboard.press("ArrowLeft")
        await expect(pointedDay(page)).toHaveText(day)
        expect(await bandOfDay()).toBe(band)
      }
    })

    test("pointing at a day shows it in every chart, and a click never opens Entry", async ({
      page,
    }) => {
      await mockHome(page)
      await openHome(page, "/trends")

      await track(page, "sleepHours").scrollIntoViewIfNeeded()

      const box = await chart(page, "sleepHours").boundingBox()

      if (!box) {
        throw new Error("The chart has no box.")
      }

      const middle = box.y + box.height / 2

      await page.mouse.move(box.x + box.width / 2, middle)
      await expect(pointedDay(page)).not.toBeEmpty()

      const marks = page.getByTestId("day-mark")

      // Sick never happened, so its row has a message in place of a chart.
      await expect(marks).toHaveCount(METRICS.length + EVENTS.length - 1)
      expect(
        new Set(
          await marks.evaluateAll((lines) =>
            lines.map((line) => line.getAttribute("x1")),
          ),
        ).size,
      ).toBe(1)

      await page.mouse.move(box.x - 100, middle)
      await expect(marks).toHaveCount(0)
      await expect(pointedDay(page)).toBeEmpty()

      await page.mouse.click(box.x + box.width / 2, middle)
      await expect(page).toHaveURL("/trends")
    })

    test("the arrow keys move the day, and Escape clears it", async ({
      page,
    }) => {
      await mockHome(page)
      await openHome(page)
      await expect(page.getByRole("slider")).toHaveCount(1)
      await rail(page).focus()
      await expect(rail(page)).toHaveAttribute(
        "aria-valuetext",
        "Use the arrow keys to choose a day",
      )

      await page.keyboard.press("ArrowLeft")
      await expect(pointedDay(page)).toHaveText("Fri, Nov 13")
      await page.keyboard.press("ArrowLeft")
      await expect(pointedDay(page)).toHaveText("Thu, Nov 12")
      await page.keyboard.press("Home")
      // The first record of the 90 days, which start on Sunday; the axis starts on the Monday before.
      await expect(rail(page)).toHaveAttribute("aria-valuenow", "0")
      await expect(pointedDay(page)).toHaveText("Mon, Aug 17")
      await page.keyboard.press("End")
      await expect(pointedDay(page)).toHaveText("Fri, Nov 13")
      await expect(rail(page)).toHaveAttribute(
        "aria-valuetext",
        /^Fri, Nov 13: Weight 76\.0 kg; Body fat .+ %; .*Joint pain: no pain recorded; .*Sick.*: not marked$/,
      )
      await page.keyboard.press("Escape")
      await expect(pointedDay(page)).toBeEmpty()
      await expect(page.getByTestId("day-mark")).toHaveCount(0)
    })

    test("the week's header and the dates stay in view while the rows scroll", async ({
      page,
    }) => {
      await mockHome(page)
      await openHome(page)
      await track(page, "sick").scrollIntoViewIfNeeded()

      await expect(rail(page)).toBeInViewport({ ratio: 1 })
      await expect(period(page, "90d")).toBeInViewport({ ratio: 1 })
    })
  })
}

const SECONDARY_GOAL: Goal = {
  ...GOAL,
  startBodyFatPercentage: 24,
  startMusclePercentage: 38,
  startWaistCm: 90,
  targetBodyFatPercentage: 15,
  targetMusclePercentage: 40,
  targetWaistCm: 78,
}

test("the water card fills the height of the overview, whatever the goal has", async ({
  page,
}) => {
  const glassHeights: number[] = []

  for (const goal of [GOAL, SECONDARY_GOAL]) {
    await mockHome(page, { goal, waterEnabled: true })
    await page.goto("/")

    const water = page.locator('[data-slot="water-card"]')
    const overview = page.getByRole("region", { name: "Last 7 days" })

    await expect(water.locator('[data-slot="water-pace"]')).toBeVisible()
    await expect(
      overview.locator('[data-slot="overview-secondary"]'),
    ).toHaveCount(goal === GOAL ? 0 : 3)
    await animationsEnd(page.locator("body"))

    const card = await water.boundingBox()
    const overviewBox = await overview.boundingBox()
    const title = await water.getByRole("heading").boundingBox()
    const overviewTitle = await overview.getByRole("heading").boundingBox()
    const button = await water
      .getByRole("button", { name: /Bottle/ })
      .boundingBox()
    const glass = await water.locator('[data-slot="water-glass"]').boundingBox()

    if (
      !card ||
      !overviewBox ||
      !title ||
      !overviewTitle ||
      !button ||
      !glass
    ) {
      throw new Error("The cards are not drawn")
    }

    expect(card.height).toBe(overviewBox.height)
    expect(title.y).toBeCloseTo(overviewTitle.y, 0)
    expect(card.y + card.height - (button.y + button.height)).toBe(16)
    glassHeights.push(glass.height)
  }

  expect(glassHeights[1]).toBeGreaterThan(glassHeights[0] ?? Infinity)
})

test("on a wider screen the overview takes the extra width, and a lone secondary goal's gauge fills its row", async ({
  page,
}) => {
  await page.setViewportSize({ height: 720, width: 1456 })
  await mockHome(page, {
    goal: { ...GOAL, startWaistCm: 90, targetWaistCm: 78 },
    waterEnabled: true,
  })
  await page.goto("/")

  const row = page.locator('[data-slot="overview-secondary"]')

  await expect(row).toHaveCount(1)

  const water = await page.locator('[data-slot="water-card"]').boundingBox()
  const rowBox = await row.boundingBox()
  const text = await row.locator("> *").first().boundingBox()
  const gauge = await row.locator("> *").last().boundingBox()

  if (!water || !rowBox || !text || !gauge) {
    throw new Error("The cards are not drawn")
  }

  expect(water.width).toBe(340)
  expect(gauge.x - (text.x + text.width)).toBe(24)
  expect(rowBox.x + rowBox.width - (gauge.x + gauge.width)).toBe(12)
})

test("a lone secondary goal already reached says so at the end of its row", async ({
  page,
}) => {
  await mockHome(page, {
    goal: { ...GOAL, startWaistCm: 90, targetWaistCm: 88 },
  })
  await page.goto("/")

  const row = page.locator('[data-slot="overview-secondary"]')
  const status = row.locator("[aria-hidden]", { hasText: "Goal reached" })

  await expect(status).toBeVisible()

  const rowBox = await row.boundingBox()
  const textRight = await status.evaluate((element) => {
    const range = document.createRange()

    range.selectNodeContents(element)

    return range.getBoundingClientRect().right
  })

  expect((rowBox?.x ?? 0) + (rowBox?.width ?? 0) - textRight).toBeCloseTo(12, 0)
})

test("the day says when a metric has no value, and what happened", async ({
  page,
}) => {
  await mockHome(page)
  await openHome(page)
  await rail(page).focus()
  await page.keyboard.press("End")

  await page.keyboard.press("ArrowLeft")
  await expect(pointedDay(page)).toHaveText("Thu, Nov 12")
  await expect(chart(page, "waistCm")).toContainText("no value")
  await expect(rail(page)).toHaveAttribute(
    "aria-valuetext",
    /; Waist: no value; /,
  )
  await expect(chart(page, "weightKg")).toContainText("76.1 kg")
  await page.keyboard.press("ArrowLeft")
  await expect(pointedDay(page)).toHaveText("Tue, Nov 10")
  await expect(chart(page, "jointPain")).toContainText(
    "Right knee 4/5, Left shoulder 2/5",
  )
  await expect(chart(page, "offProtocol")).toContainText("not marked")
})

test("the whole collapsed row expands it, and an open chart ignores clicks", async ({
  page,
}) => {
  await mockHome(page)
  await openHome(page)

  const targets = [
    () => track(page, "waistCm").getByText("Waist"),
    () => track(page, "waistCm").locator("[data-tone]"),
    () => chart(page, "waistCm"),
  ]

  for (const target of targets) {
    await target().click()
    await isOpen(page, "waistCm")
    await chart(page, "waistCm").click()
    await isOpen(page, "waistCm")
    await header(page, "waistCm").click()
    await expect(header(page, "waistCm")).toHaveAttribute(
      "aria-expanded",
      "false",
    )
  }

  // The space before the name is part of the row too.
  await track(page, "waistCm").click({ position: { x: 6, y: 30 } })
  await isOpen(page, "waistCm")

  await chart(page, "alcohol").click()
  await chart(page, "weightKg").click()
  await isOpen(page, "weightKg")
  await expect(card(page).locator('[data-mode="open"]')).toHaveCount(1)
})

test("rows, joints, the unit and the table button answer to a press", async ({
  page,
}) => {
  await mockHome(page)
  await openHome(page)

  const waitForAnimations = () =>
    expect
      .poll(() =>
        page.evaluate(() =>
          document
            .getAnimations()
            .every(({ playState }) => playState !== "running"),
        ),
      )
      .toBe(true)

  /** Presses without releasing over the element, so nothing is clicked. */
  async function expectPressAnswer(target: Locator, answering = target) {
    const look = () =>
      answering.evaluate((element) => {
        const { backgroundColor, opacity } = getComputedStyle(element)

        return `${backgroundColor} ${opacity}`
      })

    // A row still opening moves the target out from under the pointer.
    await waitForAnimations()
    await target.hover()
    await waitForAnimations()

    const resting = await look()

    await page.mouse.down()
    await expect.poll(look).not.toBe(resting)
    await page.mouse.move(0, 0)
    await page.mouse.up()
  }

  const fat = track(page, "bodyFatPercentage")

  await expectPressAnswer(
    header(page, "bodyFatPercentage"),
    fat.locator("div:has(> [data-track-chart])"),
  )
  await header(page, "bodyFatPercentage").click()
  await expectPressAnswer(header(page, "bodyFatPercentage"))
  await expectPressAnswer(fat.getByRole("button", { name: /^Unit:/ }))
  await expectPressAnswer(fat.getByRole("button", { name: "Weekly averages" }))

  await header(page, "jointPain").click()

  const joints = track(page, "jointPain").getByRole("group", { name: "Joint" })

  await expectPressAnswer(joints.getByRole("button", { name: "All joints" }))
  await expectPressAnswer(joints.getByRole("button", { name: "Right knee" }))
})

test("the keyboard expands a row and keeps the focus on it", async ({
  page,
}) => {
  await mockHome(page)
  await openHome(page)
  await header(page, "bodyFatPercentage").focus()
  await page.keyboard.press("Enter")
  await isOpen(page, "bodyFatPercentage")
  await expect(header(page, "bodyFatPercentage")).toBeFocused()
})

test("no row shows two chips, and only the open one keeps its own", async ({
  page,
}) => {
  await mockHome(page)
  await openHome(page)

  for (const key of METRICS) {
    await expect(track(page, key).locator("[data-tone]")).toHaveCount(1)
  }

  await header(page, "weightKg").click()
  await expect(card(page).locator("[data-tone]")).toHaveCount(1)
  await expect(track(page, "weightKg")).toContainText("vs previous week")
  await expect(track(page, "weightKg")).toContainText(/In 90 days.*kg less/)
})

type Reading = { average: string; hasGoal: boolean; rows: string[][] }

const readTable = (page: Page, slot: string) =>
  page
    .locator(`${slot} tbody tr`)
    .evaluateAll((rows) =>
      rows.map((row) =>
        [...row.children].map((cell) => cell.textContent ?? ""),
      ),
    )

test("averages, weekly table and goal line equal the ones in narrow Trends", async ({
  page,
}) => {
  await mockHome(page)
  await page.setViewportSize(NARROW)

  const cases = [
    { key: "weightKg", name: "Weight" },
    { key: "bodyFatPercentage", name: "Body fat" },
    { key: "sleepHours", name: "Sleep" },
  ]

  for (const choice of ["14d", "90d", "1 year", "All"]) {
    const narrow = new Map<string, Reading>()

    await page.setViewportSize(NARROW)
    await page.goto("/trends")
    await period(page, choice).click()

    for (const { key, name } of cases) {
      await page.getByRole("button", { name: /^Metric:/ }).click()
      await page
        .getByRole("dialog", { name: "Metric" })
        .getByRole("radio", { name: new RegExp(`^${name}`) })
        .click()
      await expect(
        page.getByRole("button", { name: `Metric: ${name}` }),
      ).toBeVisible()
      await page
        .getByRole("button", { name: "View weekly averages as a table" })
        .click()

      const summary = page.getByLabel("Period summary")

      narrow.set(key, {
        average: (
          (await summary.locator(".text-2xl").textContent()) ?? ""
        ).replace(/\s/g, ""),
        hasGoal: (await page.getByTestId("goal-line").count()) > 0,
        rows: await readTable(page, '[data-slot="weekly-table"]'),
      })
      await page
        .getByRole("button", { name: "View weekly averages as a table" })
        .click()
    }

    // Without it, "no line" on both sides would pass as equal.
    expect(narrow.get("weightKg")?.hasGoal).toBe(true)

    await page.setViewportSize(WIDER)
    await page.goto("/")
    await period(page, choice).click()

    for (const { key } of cases) {
      const expected = narrow.get(key)
      const row = track(page, key)

      await header(page, key).click()
      await row.getByRole("button", { name: "Weekly averages" }).click()
      expect(expected?.rows.length).toBeGreaterThan(1)
      expect(await readTable(page, `[data-track="${key}"]`)).toEqual(
        expected?.rows,
      )
      expect(
        (await row.locator("dd").last().textContent())?.replace(/\s/g, ""),
      ).toBe(expected?.average)
      expect((await row.getByTestId("goal-line").count()) > 0).toBe(
        expected?.hasGoal,
      )
    }
  }
})

test("body fat switches to a mass and back, in the numbers and the table", async ({
  page,
}) => {
  await mockHome(page)
  await openHome(page)
  await header(page, "bodyFatPercentage").click()

  const row = track(page, "bodyFatPercentage")
  const average = row.locator('[data-slot="track-average"]')

  await expect(average).toHaveText(/%$/)

  const toggle = row.getByRole("button", { name: /^Unit:/ })
  // On the unit already shown: a click anywhere changes it.
  const onPercent = { position: { x: 20, y: 20 } }

  await expect(toggle).toHaveAccessibleName("Unit: %")
  await toggle.click(onPercent)
  await expect(toggle).toHaveAccessibleName("Unit: kg")
  await expect(average).toHaveText(/kg$/)
  await row.getByRole("button", { name: "Weekly averages" }).click()

  // The week's average is the table's newest row.
  const [newest] = await readTable(page, '[data-track="bodyFatPercentage"]')

  expect(newest[1].replace(/\s/g, "")).toBe(
    ((await average.textContent()) ?? "").replace(/\s/g, ""),
  )
  await toggle.click(onPercent)
  await expect(average).toHaveText(/%$/)
})

test("changing the unit leaves the other metrics' charts alone", async ({
  page,
}) => {
  await mockHome(page)
  await openHome(page)
  await header(page, "bodyFatPercentage").click()

  // A redrawn chart replaces its groups, which fade in again.
  const marked = (key: string) => chart(page, key).locator("g[data-probe]")

  for (const key of ["weightKg", "bodyFatPercentage"]) {
    await chart(page, key)
      .locator("g")
      .evaluateAll((groups) =>
        groups.forEach((group) => group.setAttribute("data-probe", "")),
      )
  }

  const count = await marked("weightKg").count()
  const openCount = await marked("bodyFatPercentage").count()

  await track(page, "bodyFatPercentage")
    .getByRole("button", { name: /^Unit:/ })
    .click()
  await expect
    .poll(() => marked("bodyFatPercentage").count())
    .toBeLessThan(openCount)
  expect(await marked("weightKg").count()).toBe(count)
})

test("changing the period redraws every chart and names it", async ({
  page,
}) => {
  await mockHome(page)
  await openHome(page, "/trends")
  await expect(track(page, "alcohol").getByTestId("event-bar")).toHaveCount(14)
  await expect(card(page)).toContainText("per week, from 0 to 7")
  await period(page, "14d").click()
  await expect(track(page, "alcohol").getByTestId("event-bar")).toHaveCount(3)
  await expect(track(page, "weightKg")).toContainText("In 14 days")
  await period(page, "All").click()
  await expect(track(page, "alcohol").getByTestId("event-bar")).toHaveCount(9)
  await expect(card(page)).toContainText("per month")
  await expect(track(page, "weightKg")).toContainText("Since the start")
})

test("joint pain opens to its joints, each with its days", async ({ page }) => {
  await mockHome(page)
  await openHome(page)

  const row = track(page, "jointPain")

  await expect(row.locator('[data-slot="week-joints"]')).toHaveText(
    "Left shoulder, Right knee",
  )
  await expect(row).toContainText("last week: 0")
  await header(page, "jointPain").click()

  const joints = row.getByRole("group", { name: "Joint" })

  await expect(joints.getByRole("button")).toHaveText([
    "All joints 2",
    "Left shoulder 1",
    "Right knee 2",
  ])
  await expect(row).toContainText(/Days in the period2 of \d+ recorded/)
  await joints.getByRole("button", { name: "Left shoulder" }).click()
  await expect(row).toContainText(/Days in the period1 of \d+ recorded/)
  await row.getByRole("button", { name: "View as a table" }).click()
  await expect(row.getByRole("row", { name: "Nov 9–15 1 4 2/5" })).toBeVisible()

  // Opening it again starts from every joint.
  await header(page, "jointPain").click()
  await header(page, "jointPain").click()
  await expect(
    joints.getByRole("button", { name: "All joints" }),
  ).toHaveAttribute("aria-pressed", "true")
})

test("a metric that never happened keeps its row with a message", async ({
  page,
}) => {
  await mockHome(page)
  await openHome(page)
  await expect(track(page, "sick")).toContainText("No occurrences recorded.")
  await header(page, "sick").click()
  await expect(track(page, "sick")).toContainText("Sick / with symptoms")
})

test("/trends opens Home with weight expanded, across the width limit", async ({
  page,
}) => {
  await mockHome(page)
  await openHome(page, "/trends")
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Home")
  await isOpen(page, "weightKg")

  const home = page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Home" })

  await expect(home).toHaveAttribute("aria-current", "page")
  await page.setViewportSize(NARROW)
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Trends")
  await expect(page.getByTestId("trend-chart")).toBeVisible()
  await page.setViewportSize(WIDE)
  await isOpen(page, "weightKg")

  await home.click()
  await expect(page).toHaveURL("/")
  await expect(card(page).locator('[data-mode="open"]')).toHaveCount(0)
})

test("too few records keep the average and the chip, with a message in place of the chart", async ({
  page,
}) => {
  const waistDays = ["2026-11-06", "2026-11-13"]

  await mockHome(page, {
    records: RECORDS.map((item) => ({
      ...item,
      waistCm: waistDays.includes(item.date) ? item.waistCm : null,
    })),
  })
  await openHome(page)

  const row = track(page, "waistCm")

  await expect(row).toContainText("Not enough data for this period yet.")
  await expect(row).toContainText("85.2cm")
  await expect(row.locator("[data-tone]")).toContainText("Down 0.2 cm")
  await header(page, "waistCm").click()
  await expect(row.locator("[data-tone]")).toHaveCount(1)
})

test("an account without records shows no weekly card", async ({ page }) => {
  await mockHome(page, { records: [] })
  await page.goto("/")
  await expect(
    page
      .getByRole("region", { name: "Last 7 days" })
      .getByRole("button", { name: "Log today" }),
  ).toBeVisible()
  await expect(card(page)).toHaveCount(0)
})

test("the card fits its column when the first records arrive after an empty Home", async ({
  page,
}) => {
  let isEmpty = true

  await mockHome(page)
  await page.route("**/api/trends", (route) =>
    json(route, { points: isEmpty ? [] : RECORDS.map(toTrendPoint) }),
  )
  await page.goto("/")
  await expect(page.getByRole("region", { name: "Last 7 days" })).toBeVisible()
  await expect(card(page)).toHaveCount(0)

  await page.getByRole("link", { name: "History" }).click()
  await expect(page).toHaveURL("/history")
  isEmpty = false
  await page.getByRole("link", { exact: true, name: "Home" }).click()

  const plot = page.getByTestId("metric-track-chart").first()

  for (const size of [WIDE, WIDER]) {
    await page.setViewportSize(size)
    await expect
      .poll(async () => {
        const drawn = await plot.boundingBox()
        const column = await chart(page, "weightKg").boundingBox()

        return drawn && column ? column.width - drawn.width : null
      })
      .toBe(0)
  }
})

for (const { expanded, path, waterEnabled } of [
  { expanded: "no metric", path: "/", waterEnabled: false },
  { expanded: "weight", path: "/trends", waterEnabled: true },
]) {
  test(`the card shrinks with the window, with ${expanded} expanded`, async ({
    page,
  }) => {
    const sizes = [1200, 1024].map((width) => ({ height: 720, width }))
    const widths = async () => ({
      card: (await card(page).boundingBox())?.width,
      plot: (await page.getByTestId("metric-track-chart").first().boundingBox())
        ?.width,
      sideways: await page
        .getByRole("main")
        .evaluate((main) => main.scrollWidth - main.clientWidth),
    })
    const loaded: Awaited<ReturnType<typeof widths>>[] = []

    await mockHome(page, { waterEnabled })

    for (const size of sizes) {
      await page.setViewportSize(size)
      await openHome(page, path)
      loaded.push(await widths())
    }

    await page.setViewportSize({ height: 720, width: 1400 })
    await openHome(page, path)

    for (const [index, size] of sizes.entries()) {
      await page.setViewportSize(size)
      await expect.poll(widths).toEqual({ ...loaded[index], sideways: 0 })
    }

    const box = await chart(page, "weightKg").boundingBox()

    if (!box) {
      throw new Error("The chart has no box.")
    }

    // Today sits at the right end of the plot, left of the 52px scale.
    await page.mouse.move(box.x + box.width - 52, box.y + box.height / 2)
    await expect(pointedDay(page)).toHaveText("Fri, Nov 13")
  })
}

const AVERAGE_ROWS = METRICS.map(() => 112)
const EVENT_ROWS = EVENTS.map(() => 72)

/** Each row's height, and how far down it the name sits, loaded or loading. */
const measureRows = (page: Page) =>
  page
    .locator('[data-track], [data-slot="loading-track"]')
    .evaluateAll((rows) =>
      rows.map((row) => {
        const content = row.children[0]
        const name = content.querySelector("svg")?.parentElement

        return {
          height: content.getBoundingClientRect().height,
          nameTop:
            (name?.getBoundingClientRect().top ?? 0) -
            content.getBoundingClientRect().top,
        }
      }),
    )

test("averaged rows are taller than event rows, in every period", async ({
  page,
}) => {
  await mockHome(page)
  await openHome(page)

  const periods = page
    .getByRole("radiogroup", { name: "Period" })
    .getByRole("radio")

  await expect(periods).toHaveCount(5)

  for (const option of await periods.all()) {
    await option.click()
    await expect(option).toBeChecked()
    await expect
      .poll(async () => (await measureRows(page)).map(({ height }) => height))
      .toEqual([...AVERAGE_ROWS, ...EVENT_ROWS])

    for (const key of METRICS) {
      const svg = chart(page, key).getByTestId("metric-track-chart")

      await expect(svg).toHaveAttribute("height", "112")
    }
  }
})

test("the averaged rows fit together under the header in a 900px tall window", async ({
  page,
}) => {
  await page.setViewportSize({ height: 900, width: 1024 })
  await mockHome(page)
  await openHome(page)

  const top = (await card(page).boundingBox())?.y ?? 0
  const last = await track(page, "energy").boundingBox()

  expect((last?.y ?? Infinity) + (last?.height ?? 0) - top).toBeLessThanOrEqual(
    900,
  )
})

test("the pointed value and the extremes stay inside an averaged row", async ({
  page,
}) => {
  await mockHome(page)
  await openHome(page)
  await rail(page).focus()
  await page.keyboard.press("ArrowLeft")

  for (const key of METRICS) {
    const outside = await chart(page, key).evaluate((element) => {
      const row = element.getBoundingClientRect()

      // A text's box has the font's line spacing above the digits, which may cross the edge by a pixel or two.
      return [...element.querySelectorAll("text")].filter((text) => {
        const box = text.getBoundingClientRect()

        return box.top < row.top - 2 || box.bottom > row.bottom
      }).length
    })

    expect(outside).toBe(0)
  }
})

for (const path of ["/", "/trends"]) {
  test(`loading keeps the final heights on ${path}`, async ({ page }) => {
    let release = () => {}

    await mockHome(page, {
      hold: new Promise((resolve) => {
        release = resolve
      }),
    })
    await page.goto(path)
    await expect(page.locator('[data-slot="loading-track"]')).toHaveCount(
      METRICS.length + EVENTS.length,
    )

    const loading = await card(page).boundingBox()
    const loadingRows = await measureRows(page)

    await expect(card(page)).toHaveAttribute("aria-busy", "true")
    release()
    await expect(page.getByTestId("metric-track-chart").first()).toBeVisible()
    expect((await card(page).boundingBox())?.height).toBe(loading?.height)

    const loadedRows = await measureRows(page)

    expect(loadedRows.map(({ height }) => height)).toEqual(
      loadingRows.map(({ height }) => height),
    )
    // An event row's numbers can take a third line, which moves its name up.
    expect(loadedRows.slice(0, METRICS.length)).toEqual(
      loadingRows.slice(0, METRICS.length),
    )
  })
}

test("a failed load shows the error in the card and Try again reloads it", async ({
  page,
}) => {
  await mockHome(page, { trendsStatuses: [500, 500, 500, 500] })
  await page.goto("/")
  await expect(card(page).getByRole("alert")).toBeVisible({ timeout: 15000 })
  await page.unroute("**/api/trends")
  await page.route("**/api/trends", (route) =>
    json(route, { points: RECORDS.map(toTrendPoint) }),
  )
  await card(page).getByRole("button", { name: "Try again" }).click()
  await expect(page.getByTestId("metric-track-chart").first()).toBeVisible()
})

test("a change waiting to sync is a hollow point outside the averages", async ({
  page,
}) => {
  await mockHome(page, {
    records: RECORDS.filter(({ date }) => date !== TODAY),
  })
  await openHome(page)

  const before = await track(page, "weightKg").locator(".text-xl").textContent()

  await openEntry(page, TODAY)
  await page.getByRole("textbox", { name: "Weight" }).pressSequentially("900")
  await page.getByRole("button", { name: "Save" }).click()
  await expect(page).toHaveURL("/")

  await expect(
    track(page, "weightKg").locator("circle[data-pending]"),
  ).toHaveCount(1)
  await expect(track(page, "weightKg").locator(".text-xl")).toHaveText(
    before ?? "",
  )
  await expect(
    card(page).locator('[data-slot="pending-points-note"]'),
  ).toBeVisible()
  await rail(page).press("End")
  await expect(chart(page, "weightKg")).toContainText("90.0 kg")
})

test.describe("touch", () => {
  test.use({ hasTouch: true })

  /** Touches the body fat chart for `holdMs`, dragging sideways when held unless `isStill`. */
  async function touchChart(page: Page, holdMs: number, isStill = false) {
    const box = await chart(page, "bodyFatPercentage").boundingBox()
    const x = (box?.x ?? 0) + 200
    const y = (box?.y ?? 0) + 30
    const cdp = await page.context().newCDPSession(page)

    await cdp.send("Input.dispatchTouchEvent", {
      touchPoints: [{ x, y }],
      type: "touchStart",
    })
    await letTimePass(page, holdMs)

    if (holdMs > 0 && !isStill) {
      await cdp.send("Input.dispatchTouchEvent", {
        touchPoints: [{ x: x + 60, y: y - 40 }],
        type: "touchMove",
      })
    }

    await cdp.send("Input.dispatchTouchEvent", {
      touchPoints: [],
      type: "touchEnd",
    })
  }

  test("holding a chart reads its days without scrolling or expanding", async ({
    page,
  }) => {
    await mockHome(page)
    await openHome(page)
    await touchChart(page, 400)
    await expect(pointedDay(page)).not.toBeEmpty()
    await expect(header(page, "bodyFatPercentage")).toHaveAttribute(
      "aria-expanded",
      "false",
    )
    expect(
      await page.getByRole("main").evaluate((main) => main.scrollTop),
    ).toBe(0)
  })

  test("letting go of a chart held still doesn't expand it", async ({
    page,
  }) => {
    await mockHome(page)
    await openHome(page)
    await touchChart(page, 400, true)
    await expect(pointedDay(page)).not.toBeEmpty()
    // Long enough for the click a browser sends after the touch.
    await letTimePass(page, 300)
    await expect(header(page, "bodyFatPercentage")).toHaveAttribute(
      "aria-expanded",
      "false",
    )
  })

  test("a tap on a collapsed chart expands it", async ({ page }) => {
    await mockHome(page)
    await openHome(page)
    await touchChart(page, 0)
    await isOpen(page, "bodyFatPercentage")
  })
})

test("a row grows into place, and at once with reduced motion", async ({
  page,
}) => {
  await mockHome(page)
  await openHome(page)

  const transitionSeconds = () =>
    track(page, "weightKg").evaluate((row) =>
      parseFloat(getComputedStyle(row.children[0]).transitionDuration),
    )

  expect(await transitionSeconds()).toBe(0.2)
  await page.emulateMedia({ reducedMotion: "reduce" })
  expect(await transitionSeconds()).toBeLessThan(0.001)
})

/** Clicks `target` and samples every frame until the page has been still for a while; `stallMs` blocks one frame early in the move. */
async function sampleFrames(
  page: Page,
  target: string,
  rows: string[],
  stallMs = 0,
) {
  return page.evaluate(
    async ({ rows, stallMs, target }) => {
      const find = (selector: string) => {
        const element = document.querySelector<HTMLElement>(selector)

        if (!element) {
          throw new Error(`Nothing matches ${selector}.`)
        }

        return element
      }
      const sample = () => ({
        lines: rows.map((key) =>
          find(
            `[data-track="${key}"] [data-testid="weekly-line"]`,
          ).getAttribute("points"),
        ),
        nameTops: [...document.querySelectorAll("[data-track]")].map(
          (row) =>
            (row
              .querySelector("button svg")
              ?.parentElement?.getBoundingClientRect().top ?? 0) -
            row.getBoundingClientRect().top,
        ),
      })
      const samples = [sample()]

      find(target).click()

      const start = performance.now()
      const isMoving = () => {
        const recent = samples.slice(-10).map((item) => JSON.stringify(item))

        return new Set(recent).size > 1
      }
      let hasStalled = stallMs === 0

      // A busy machine draws few frames, so a fixed time could end before the move does.
      while (performance.now() - start < 600 || isMoving()) {
        await new Promise(requestAnimationFrame)
        samples.push(sample())

        // The second shape only sets the move's starting time.
        if (
          !hasStalled &&
          new Set(samples.map(({ lines }) => lines[0])).size > 2
        ) {
          hasStalled = true

          const stalledAt = performance.now()

          while (performance.now() - stalledAt < stallMs);
        }
      }

      return samples
    },
    { rows, stallMs, target },
  )
}

const LINES = ["weightKg", "sleepHours"]
const PERIOD_1Y = '[role="radiogroup"] [role="radio"]:nth-of-type(4)'

for (const { name, stallMs } of [
  {
    name: "a new period moves the lines to their new places, as in narrow Trends",
    stallMs: 0,
  },
  {
    // Longer than the whole move.
    name: "a frame that takes too long doesn't make the lines jump",
    stallMs: 500,
  },
]) {
  test(name, async ({ page }) => {
    await mockHome(page)
    await openHome(page)

    const samples = await sampleFrames(page, PERIOD_1Y, LINES, stallMs)

    await expect(period(page, "1 year")).toBeChecked()

    for (const index of LINES.keys()) {
      // Two shapes would be a jump.
      expect(
        new Set(samples.map(({ lines }) => lines[index])).size,
      ).toBeGreaterThan(5)
    }
  })
}

test("with reduced motion a new period shows at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await mockHome(page)
  await openHome(page)

  const samples = await sampleFrames(page, PERIOD_1Y, LINES)

  expect(new Set(samples.map(({ lines }) => lines[0])).size).toBe(2)
})

for (const key of ["musclePercentage", "jointPain"]) {
  test(`opening and closing ${key} never makes a name jump in its row`, async ({
    page,
  }) => {
    await mockHome(page)
    await openHome(page)

    for (const expanded of ["true", "false"]) {
      const samples = await sampleFrames(
        page,
        `[data-track="${key}"] button`,
        LINES,
      )
      const [before] = samples
      const last = samples[samples.length - 1]

      await expect(header(page, key)).toHaveAttribute("aria-expanded", expanded)

      for (const [row, top] of before.nameTops.entries()) {
        const tops = samples.map(({ nameTops }) => nameTops[row])
        const ends = [top, last.nameTops[row]]

        expect(Math.min(...tops)).toBeGreaterThanOrEqual(Math.min(...ends) - 3)
        expect(Math.max(...tops)).toBeLessThanOrEqual(Math.max(...ends) + 3)
      }
    }
  })
}

test("the joints open and close by height, with their row", async ({
  page,
}) => {
  await mockHome(page)
  await openHome(page)

  const animationAfterClick = () =>
    track(page, "jointPain").evaluate(async (row) => {
      row.querySelector("button")?.click()
      await new Promise(requestAnimationFrame)

      const content = [
        ...row.querySelectorAll('[data-slot="collapsible-content"]'),
      ].find((element) => element.querySelector('[role="group"]'))
      const style = content && getComputedStyle(content)

      return style && [style.animationName, style.animationDuration]
    })

  expect(await animationAfterClick()).toEqual(["collapsible-down", "0.2s"])
  await expect(
    track(page, "jointPain").getByRole("group", { name: "Joint" }),
  ).toBeVisible()
  expect(await animationAfterClick()).toEqual(["collapsible-up", "0.2s"])
  await expect(
    track(page, "jointPain").getByRole("group", { name: "Joint" }),
  ).toHaveCount(0)
})
