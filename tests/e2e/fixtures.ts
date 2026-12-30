import {
  expect,
  type Locator,
  type Page,
  type Response,
  test as base,
} from "@playwright/test"
import * as z from "zod"

import {
  DEFAULT_MEASUREMENT_FIELDS,
  normalizeMeasurementFields,
} from "../../domain/measurement-fields"
import type {
  Language,
  OptionalMeasurementField,
  SessionResponse,
} from "../../contracts/auth"

import type {
  WeekEventDays,
  WeeklyAverages,
  WeekSummary,
} from "../../contracts/dashboard"
import type { GoalResponse } from "../../contracts/goals"
import type { TrendPoint } from "../../contracts/trends"
import type {
  ListedMeasurement,
  Measurement,
  MeasurementLookup,
} from "../../contracts/measurements"
import { NotFoundError } from "../../infra/errors"

import { contractOf, routeOf } from "../response-contracts"

export { expect, type Locator, type Page, type Route } from "@playwright/test"

/** How a JSON answer differs from what the API can send, or null when it doesn't. */
async function contractProblem(response: Response): Promise<string | null> {
  const { pathname } = new URL(response.url())
  const headers = response.headers()
  const isJson = headers["content-type"]?.includes("json")
  // The page reads a file as a blob, whose body the browser doesn't keep for the test.
  const isFile = headers["content-disposition"]?.startsWith("attachment")

  if (!pathname.startsWith("/api/") || !isJson || isFile) {
    return null
  }

  const method = response.request().method()
  const route = routeOf(method, pathname)
  const status = response.status()
  const schema = route && contractOf(route, status)

  if (!schema) {
    return `${method} ${pathname} never answers ${status} with JSON`
  }

  // A page that navigated away takes the body with it.
  const body = await response.text().catch(() => null)
  const parsed = body === null ? null : schema.safeParse(JSON.parse(body))

  return parsed?.error
    ? `${method} ${pathname} -> ${status}\n${z.prettifyError(parsed.error)}`
    : null
}

type Fixtures = {
  /** Turn on, with `test.use`, for a test about an answer the API should never give. */
  hasBrokenMocks: boolean
  mockContracts: void
  unmockedApi: void
}

export const test = base.extend<Fixtures>({
  hasBrokenMocks: [false, { option: true }],
  // A mock the API could never send lets a spec pass while the real screen breaks.
  mockContracts: [
    async ({ hasBrokenMocks, page }, use) => {
      const checks: Promise<string | null>[] = []

      page.on("response", (response) => {
        checks.push(contractProblem(response))
      })
      await use()

      const problems = (await Promise.all(checks)).filter(Boolean)

      if (!hasBrokenMocks) {
        expect(
          [...new Set(problems)].join("\n\n"),
          "A mock answers what the API never would",
        ).toBe("")
      }
    },
    { auto: true },
  ],

  // Registered before each spec's own routes, so those take precedence. 500 is what the
  // Vite proxy returns when no API server runs, minus its ECONNREFUSED log noise.
  unmockedApi: [
    async ({ page }, use) => {
      await page.route(
        (url) => url.pathname.startsWith("/api/"),
        (route) => route.fulfill({ status: 500 }),
      )
      await use()
    },
    { auto: true },
  ],
})

/** The `eventDays` of a dashboard week without any occurrence. */
export const noEventDays: WeekEventDays = {
  alcohol: 0,
  jointPain: {},
  offProtocol: 0,
  sick: 0,
}

/** The averages of a week without records. */
export const noAverages: WeeklyAverages = {
  alcohol: null,
  bmi: null,
  bodyFatKg: null,
  bodyFatPercentage: null,
  disposition: null,
  energy: null,
  jointPain: {},
  muscleKg: null,
  musclePercentage: null,
  restingMetabolismKcal: null,
  sleepHours: null,
  waistCm: null,
  weightKg: null,
}

/** The current week, 2026-06-08 to 14, without records. */
export const emptyWeek: WeekSummary = {
  averages: noAverages,
  eventDays: noEventDays,
  isCurrentWeek: true,
  isPartialWeek: true,
  measurementCount: 0,
  recordedDates: [],
  weekEndDate: "2026-06-14",
  weekStartDate: "2026-06-08",
}

/** The `GET /api/goal` body of an account with no goal and no record to start one from. */
export const noGoal: GoalResponse = {
  goal: null,
  minStart: null,
  startReference: {
    bodyFatPercentage: null,
    musclePercentage: null,
    waistCm: null,
    weightKg: null,
  },
}

/** A day of `GET /api/trends` with only a weight, unless `values` adds more. */
export const trendPoint = (
  date: string,
  weightKg: number,
  values: Partial<TrendPoint> = {},
): TrendPoint => ({
  alcohol: null,
  bmi: null,
  bodyFatPercentage: null,
  date,
  disposition: null,
  energy: null,
  jointPain: {},
  musclePercentage: null,
  offProtocol: null,
  restingMetabolismKcal: null,
  sick: null,
  sleepHours: null,
  waistCm: null,
  weightKg,
  ...values,
})

/** The same day as `GET /api/measurements` lists it. */
export const listedMeasurement = (
  date: string,
  weightKg: number,
  values: Partial<ListedMeasurement> = {},
): ListedMeasurement => {
  const { bmi, ...point } = trendPoint(date, weightKg)

  return {
    ...point,
    createdAt: `${date}T10:00:00.000Z`,
    derived: { bmi, bodyFatKg: null, muscleKg: null },
    id: `m-${date}`,
    notes: null,
    updatedAt: `${date}T10:00:00.000Z`,
    weightKg,
    ...values,
  }
}

/** The `GET /api/measurements/by-date/:date` body of a stored day; `item` may be a listed measurement. */
export const lookupOf = (item: Measurement): MeasurementLookup => ({
  heightCm: 180,
  // Only the list carries it; JSON leaves an undefined value out.
  item: Object.assign({}, item, { derived: undefined }),
})

/** The 404 body of a date without a record. */
export const recordNotFound = new NotFoundError({
  action: "Enter another date.",
  code: "MEASUREMENT_NOT_FOUND",
  message: "Measurement not found.",
}).toJSON()

/** The highlight the app draws over a masked number field on a touch screen. */
export const highlightOf = (field: Locator) =>
  field.locator("xpath=following-sibling::*[@data-slot='input-highlight']")

/** The `GET /api/auth/session` body for a signed-in user, stored in the zone the browser reports so the app sends no zone sync. */
export const signedInSession: SessionResponse = {
  user: {
    displayName: "Ana",
    email: "ana@example.com",
    heightCm: 180,
    id: "user-1",
    reminderTime: null,
    measurementFields: [...DEFAULT_MEASUREMENT_FIELDS],
    language: "pt-BR",
    weightUnit: "kg",
    lengthUnit: "cm",
    waterEnabled: false,
    waterTargetMl: null,
    waterStopTime: null,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  },
}

/** `signedInSession` for an account in English, the language of the screens whose specs select by English text. */
export const signedInEnglishSession: SessionResponse = {
  user: { ...signedInSession.user, language: "en" },
}

/** Answers the session with the default fields minus `hidden`; call after the spec's own mock so it takes precedence. */
export async function hideMeasurementFields(
  page: Page,
  hidden: OptionalMeasurementField[],
  language: Language = signedInSession.user.language,
) {
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({
      body: JSON.stringify({
        user: {
          ...signedInSession.user,
          language,
          measurementFields: DEFAULT_MEASUREMENT_FIELDS.filter(
            (field) => !hidden.includes(field),
          ),
        },
      }),
      contentType: "application/json",
    }),
  )
}

/** Answers the session with the default fields plus `shown`; call after the spec's own mock so it takes precedence. */
export async function showMeasurementFields(
  page: Page,
  shown: OptionalMeasurementField[],
  language: Language = signedInSession.user.language,
) {
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({
      body: JSON.stringify({
        user: {
          ...signedInSession.user,
          language,
          measurementFields: normalizeMeasurementFields([
            ...DEFAULT_MEASUREMENT_FIELDS,
            ...shown,
          ]),
        },
      }),
      contentType: "application/json",
    }),
  )
}
