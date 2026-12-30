import { describe, expect, it } from "vitest"

import {
  emptyGoalForm,
  getGoalDraft,
  goalToForm,
  type GoalFormState,
} from "../../apps/web/src/routes/goal/edit/lib/goal-draft"
import {
  BAND_BOTTOM_ID,
  BAND_TOP_ID,
  DRAFT_GOAL_ID,
  draftOfGoal,
  getGoalProjection,
  getPastProjection,
  TODAY_KEY,
} from "../../apps/web/src/routes/goal/lib/goal-projection"
import { METRIC_UNITS, type Units } from "../../apps/web/src/lib/units"
import type { Goal } from "../../contracts/goals"
import type { TrendPoint } from "../../contracts/trends"

// A Wednesday
const TODAY = "2026-06-10"
const IMPERIAL: Units = { length: "in", weight: "lb" }

const form = (overrides: Partial<GoalFormState> = {}): GoalFormState => ({
  ...emptyGoalForm(TODAY),
  weightDigits: "720",
  ...overrides,
})

const record = (
  date: string,
  weightKg: number,
  extra: { pending?: true } = {},
): TrendPoint & { pending?: true } => ({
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
  ...extra,
})

const draftOf = (
  overrides: Partial<GoalFormState> = {},
  {
    saved = null,
    startWeightKg = 80,
    units = METRIC_UNITS,
  }: {
    saved?: Goal | null
    startWeightKg?: number | null
    units?: Units
  } = {},
) => getGoalDraft({ saved, startWeightKg, state: form(overrides), units })

const project = (
  overrides: Partial<GoalFormState> = {},
  {
    currentWeightKg = 78,
    records = [record("2026-06-03", 79), record("2026-06-09", 78)],
    units = METRIC_UNITS,
  }: {
    currentWeightKg?: number | null
    records?: Array<TrendPoint & { pending?: true }>
    units?: Units
  } = {},
) =>
  getGoalProjection({
    currentWeightKg,
    draft: draftOf(overrides, { units }),
    records,
    today: TODAY,
    units,
  })

const lineOf = (projection: ReturnType<typeof project>, id: string) =>
  projection.goalLine.find(({ goalId }) => goalId === id)?.points

describe("getGoalDraft", () => {
  const saved: Goal = {
    deadline: null,
    endDate: null,
    id: "g1",
    startBodyFatPercentage: null,
    startDate: TODAY,
    startMusclePercentage: null,
    startWaistCm: null,
    startWeightKg: 80,
    targetBodyFatPercentage: null,
    targetMusclePercentage: null,
    targetWaistCm: null,
    targetWeightKg: 72.03,
    toleranceKg: null,
    type: "lose",
    weeklyRateKg: null,
  }

  it("reads the goal the form describes", () => {
    expect(
      draftOf({ deadline: "2026-08-10", paceChoice: "deadline" }).goal,
    ).toMatchObject({
      deadline: "2026-08-10",
      startDate: TODAY,
      startWeightKg: 80,
      targetWeightKg: 72,
      weeklyRateKg: null,
    })
  })

  it.each([
    ["no target", { weightDigits: "" }],
    ["a half-typed target", { weightDigits: "72" }],
    ["a target above the start of a Lose goal", { weightDigits: "810" }],
    ["a target below the start of a Gain goal", { type: "gain" as const }],
  ])("has no goal with %s", (_, overrides) => {
    expect(draftOf(overrides).goal).toBeNull()
  })

  it("has no goal without a start weight", () => {
    expect(draftOf({}, { startWeightKg: null }).goal).toBeNull()
  })

  it.each([
    ["a pace of zero", { paceChoice: "rate" as const, rateDigits: "0" }],
    ["a pace left empty", { paceChoice: "rate" as const }],
    ["a deadline not chosen yet", { paceChoice: "deadline" as const }],
    [
      "a deadline on the start",
      { deadline: TODAY, paceChoice: "deadline" as const },
    ],
  ])("counts %s as no pace", (_, overrides) => {
    expect(draftOf(overrides).goal).toMatchObject({
      deadline: null,
      weeklyRateKg: null,
    })
  })

  it("starts from the saved weight until the one of its start date loads", () => {
    const missing = { saved, startWeightKg: null }

    expect(draftOf({}, missing).goal?.startWeightKg).toBe(80)
    expect(draftOf({ startDate: "2026-06-01" }, missing).goal).toBeNull()
  })

  it("keeps the stored kg of a target left as shown in pounds", () => {
    expect(
      draftOf(goalToForm(saved, IMPERIAL), { saved, units: IMPERIAL }).goal
        ?.targetWeightKg,
    ).toBe(72.03)
  })
})

describe("getGoalProjection", () => {
  it("runs from four weeks ago to the deadline", () => {
    const projection = project({
      deadline: "2026-08-10",
      paceChoice: "deadline",
    })

    expect(projection.start).toBe("2026-05-13")
    expect(projection.end).toBe("2026-08-10")
    expect(lineOf(projection, DRAFT_GOAL_ID)).toEqual([
      { date: TODAY, value: 80 },
      { date: "2026-08-10", value: 72 },
    ])
  })

  it("starts with a goal older than four weeks, and leaves out what came before it", () => {
    const projection = project(
      { startDate: "2026-04-01" },
      { records: [record("2026-03-30", 90), record("2026-04-02", 80)] },
    )

    expect(projection.start).toBe("2026-04-01")
    expect(projection.points.map(({ date }) => date)).toEqual(["2026-04-02"])
  })

  it("ends on the date a weekly pace implies", () => {
    // 8 kg at 1 kg a week
    expect(project({ paceChoice: "rate", rateDigits: "100" })).toMatchObject({
      deadline: "2026-08-05",
      end: "2026-08-05",
    })
  })

  it("runs past today without a date to end on, with the target across it", () => {
    const projection = project()

    expect(projection.end).toBe("2026-06-24")
    expect(
      lineOf(projection, DRAFT_GOAL_ID)?.map(({ value }) => value),
    ).toEqual([72, 72])
  })

  it("reaches today when the deadline has passed", () => {
    expect(
      project({
        deadline: "2026-06-01",
        paceChoice: "deadline",
        startDate: "2026-04-01",
      }),
    ).toMatchObject({ end: TODAY, status: "deadline_passed" })
  })

  it("ends the weekly line on today's average in place of the running week", () => {
    expect(
      project().weeks.map(({ average, weekStartDate }) => [
        weekStartDate,
        average,
      ]),
    ).toEqual([
      ["2026-06-01", 79],
      [TODAY_KEY, 78],
    ])
  })

  it.each([
    ["the last weight is older than 7 days", [record("2026-06-03", 79)]],
    [
      "the only recent one waits to sync",
      [record("2026-06-03", 79), record("2026-06-09", 78, { pending: true })],
    ],
  ])("has no average of today and no status when %s", (_, records) => {
    const projection = project(
      { startDate: "2026-06-01", type: "lose" },
      { records },
    )

    expect(projection.weeks.map(({ weekStartDate }) => weekStartDate)).toEqual([
      "2026-06-01",
    ])
    expect(projection.status).toBeNull()
    expect(projection.remainingKg).toBe(6)
  })

  it("judges the pace from the goal's second day", () => {
    const pace = { deadline: "2026-08-10", paceChoice: "deadline" as const }

    expect(project(pace).status).toBeNull()
    expect(project({ ...pace, startDate: "2026-06-09" }).status).toBe("ahead")
  })

  it("draws Maintain's range and judges it at once", () => {
    const maintain = {
      toleranceDigits: "10",
      type: "maintain" as const,
      weightDigits: "780",
    }
    const projection = project(maintain)

    expect(lineOf(projection, BAND_BOTTOM_ID)?.[0].value).toBe(77)
    expect(lineOf(projection, BAND_TOP_ID)?.[0].value).toBe(79)
    expect(projection).toMatchObject({
      remainingKg: null,
      status: "in_band",
      toleranceKg: 1,
    })
    expect(project({ ...maintain, weightDigits: "750" }).status).toBe(
      "out_of_band",
    )
  })

  it("draws in the account's units", () => {
    const projection = project({ weightDigits: "1587" }, { units: IMPERIAL })

    expect(projection.points[1].value).toBeCloseTo(172, 0)
    expect(lineOf(projection, DRAFT_GOAL_ID)?.[0].value).toBeCloseTo(158.7, 1)
    expect(projection.remainingKg).toBeCloseTo(6, 0)
  })

  it("has no axis with nothing to draw", () => {
    expect(
      project({ weightDigits: "" }, { currentWeightKg: null, records: [] })
        .axis,
    ).toBeNull()
  })
})

describe("getPastProjection", () => {
  const past = {
    deadline: "2026-05-20",
    endDate: "2026-05-30",
    id: "g1",
    startBodyFatPercentage: null,
    startDate: "2026-05-01",
    startMusclePercentage: null,
    startWaistCm: null,
    startWeightKg: 80,
    targetBodyFatPercentage: null,
    targetMusclePercentage: null,
    targetWaistCm: null,
    targetWeightKg: 75,
    toleranceKg: null,
    type: "lose" as const,
    weeklyRateKg: null,
  }
  const records = [
    record("2026-04-30", 81),
    record("2026-05-01", 80),
    record("2026-05-29", 77),
    record("2026-05-31", 60),
  ]
  const projection = getPastProjection({
    finalKg: 77,
    goal: past,
    records,
    units: METRIC_UNITS,
  })

  it("covers the goal's own days, whatever was recorded around them", () => {
    expect(projection).toMatchObject({ end: "2026-05-30", start: "2026-05-01" })
    expect(projection.points.map(({ date }) => date)).toEqual([
      "2026-05-01",
      "2026-05-29",
    ])
  })

  it("draws the way to the target, which goes on past the deadline to the last day", () => {
    expect(lineOf(projection, "g1")).toEqual([
      { date: "2026-05-01", value: 80 },
      { date: "2026-05-20", value: 75 },
      { date: "2026-05-30", value: 75 },
    ])
  })

  it("stops the way at the last day when the deadline was still ahead", () => {
    const ended = getPastProjection({
      finalKg: 77,
      goal: { ...past, deadline: "2026-06-28" },
      records,
      units: METRIC_UNITS,
    })

    expect(ended.end).toBe("2026-05-30")
    expect(lineOf(ended, "g1")?.at(-1)).toEqual({
      date: "2026-05-30",
      value: 77.5,
    })
  })

  it("ends the weekly line on the final average", () => {
    expect(projection.weeks.at(-1)).toMatchObject({
      average: 77,
      weekEndDate: "2026-05-30",
      weekStartDate: TODAY_KEY,
    })
  })

  it("keeps the final average of a goal shorter than its window", () => {
    const short = getPastProjection({
      finalKg: 81,
      goal: { ...past, endDate: "2026-05-03", startDate: "2026-05-02" },
      records: [record("2026-04-30", 81)],
      units: METRIC_UNITS,
    })

    expect(short.points).toEqual([])
    expect(short.weeks).toHaveLength(1)
  })
})

describe("draftOfGoal", () => {
  it("draws a stored goal as the form does", () => {
    const stored = getGoalDraft({
      saved: null,
      startWeightKg: 80,
      state: form(),
      units: METRIC_UNITS,
    }).goal!

    expect(draftOfGoal(stored)).toEqual({
      goal: stored,
      startDate: TODAY,
      startWeightKg: 80,
      type: "lose",
    })
  })
})
