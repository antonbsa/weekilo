import { existsSync, readdirSync, readFileSync } from "node:fs"

import type { InfiniteData } from "@tanstack/react-query"
import { describe, expect, it } from "vitest"
import * as z from "zod"

import type { listApiTokens } from "../../apps/web/src/api/api-tokens"
import type { getSessionUser } from "../../apps/web/src/api/auth"
import type { listConnectedApps } from "../../apps/web/src/api/connected-apps"
import type { getWeeklyDashboard } from "../../apps/web/src/api/dashboard"
import type {
  getGoal,
  getGoalAtStart,
  getGoalHistory,
} from "../../apps/web/src/api/goal"
import type { getHistoryWeeks } from "../../apps/web/src/api/history"
import type {
  getMeasurementByDate,
  listMeasurements,
} from "../../apps/web/src/api/measurements"
import { PERSIST_FORMAT_VERSION } from "../../apps/web/src/api/persist"
import {
  isPersistedQueryKey,
  queryKeys,
} from "../../apps/web/src/api/query-keys"
import type { getTrends } from "../../apps/web/src/api/trends"
import type {
  getWaterContainers,
  getWaterToday,
} from "../../apps/web/src/api/water"
import type { recordedDaysQuery } from "../../apps/web/src/hooks/use-measurements"
import { ApiTokenSummary } from "../../contracts/api-tokens"
import { SessionUser } from "../../contracts/auth"
import { ConnectedApp } from "../../contracts/connected-apps"
import { WeeklyDashboard } from "../../contracts/dashboard"
import { Goal, GoalResponse } from "../../contracts/goals"
import { HistoryWeeksPage } from "../../contracts/history"
import {
  ListedMeasurement,
  MeasurementLookup,
} from "../../contracts/measurements"
import { TrendsResponse } from "../../contracts/trends"
import { WaterContainer, WaterTodayResponse } from "../../contracts/water"

type Fetched<F extends (...args: never[]) => Promise<unknown>> = NonNullable<
  Awaited<ReturnType<F>>
>

/** What each stored query holds, by its key without dates. */
type StoredData = {
  "api-tokens": Fetched<typeof listApiTokens>
  "connected-apps": Fetched<typeof listConnectedApps>
  dashboard: Fetched<typeof getWeeklyDashboard>
  goal: Fetched<typeof getGoal>
  "goal/at-start": Fetched<typeof getGoalAtStart>
  "goal/history": Fetched<typeof getGoalHistory>
  "measurements/by-date": Fetched<typeof getMeasurementByDate>
  "measurements/history-weeks": InfiniteData<
    Fetched<typeof getHistoryWeeks>,
    string | undefined
  >
  "measurements/month": Fetched<ReturnType<typeof recordedDaysQuery>["queryFn"]>
  "measurements/previous": Fetched<typeof listMeasurements>
  "measurements/seven-days": Fetched<typeof listMeasurements>
  "measurements/trends": Fetched<typeof getTrends>
  "session-user": Fetched<typeof getSessionUser>
  "water/containers": Fetched<typeof getWaterContainers>
  "water/today": Fetched<typeof getWaterToday>
}

type StoredSchemas = {
  [Key in keyof StoredData]: z.ZodType<StoredData[Key]>
}

const STORED = {
  "api-tokens": z.array(ApiTokenSummary),
  "connected-apps": z.array(ConnectedApp),
  dashboard: WeeklyDashboard,
  goal: GoalResponse,
  "goal/at-start": GoalResponse,
  "goal/history": z.array(Goal),
  "measurements/by-date": MeasurementLookup,
  "measurements/history-weeks": z.object({
    pageParams: z.array(z.string().optional()),
    pages: z.array(HistoryWeeksPage),
  }),
  "measurements/month": z.array(z.string()),
  "measurements/previous": z.array(ListedMeasurement),
  "measurements/seven-days": z.array(ListedMeasurement),
  "measurements/trends": TrendsResponse,
  "session-user": SessionUser,
  "water/containers": z.array(WaterContainer),
  "water/today": WaterTodayResponse,
} satisfies StoredSchemas

type JsonSchema = z.core.JSONSchema.JSONSchema

/** One line per value, such as `goal.goal.toleranceKg: null | number`, so a diff names the field that changed. */
function describeShape(path: string, schema: JsonSchema): string[] {
  const options = schema.anyOf as JsonSchema[] | undefined

  if (options) {
    const nested = options.filter(({ properties }) => properties)

    return [
      `${path}: ${options.map(describeValue).sort().join(" | ")}`,
      ...nested.flatMap((option) => describeShape(path, option)),
    ]
  }

  if (schema.items) {
    return describeShape(`${path}[]`, schema.items as JsonSchema)
  }

  if (schema.properties) {
    return Object.entries(schema.properties).flatMap(([name, value]) =>
      describeShape(
        `${path}.${name}${schema.required?.includes(name) ? "" : "?"}`,
        value as JsonSchema,
      ),
    )
  }

  if (schema.propertyNames) {
    const names = (schema.propertyNames as JsonSchema).enum ?? []

    return describeShape(
      `${path}{${names.join(",")}}`,
      schema.additionalProperties as JsonSchema,
    )
  }

  return [`${path}: ${describeValue(schema)}`]
}

function describeValue({ const: only, enum: values, type }: JsonSchema) {
  return only !== undefined
    ? JSON.stringify(only)
    : (values?.map((value) => JSON.stringify(value)).join(" | ") ??
        [type].flat().sort().join(" | "))
}

const DATE = "2026-06-10"
const RECORDS = new URL("persisted-shapes/", import.meta.url)
const record = new URL(`${PERSIST_FORMAT_VERSION}.txt`, RECORDS)

describe("data kept on the device between versions", () => {
  it("describes every persisted query", () => {
    const persisted = Object.values(queryKeys)
      .map((key) => (typeof key === "function" ? key(DATE) : key))
      .filter(isPersistedQueryKey)
      .map((key) => key.filter((part) => part !== DATE).join("/"))

    expect(Object.keys(STORED).sort()).toEqual([...new Set(persisted)].sort())
  })

  it("keeps its shape for as long as PERSIST_FORMAT_VERSION does", async () => {
    const shape = Object.entries(STORED)
      .flatMap(([key, schema]) =>
        describeShape(key, z.toJSONSchema(schema) as JsonSchema),
      )
      .join("\n")
      .concat("\n")

    if (!existsSync(record)) {
      // Records a new version's shape here, and fails on CI when the record was not committed.
      await expect(shape).toMatchFileSnapshot(record.pathname)

      return
    }

    // Not a snapshot, which `vitest -u` would rewrite and so accept the change unseen.
    expect(
      shape,
      `The new build would read data stored in the old shape. Raise PERSIST_FORMAT_VERSION (ADR 0078), delete ${PERSIST_FORMAT_VERSION}.txt and run this test again to record the new shape. Keep the version, and only record again, when the new build also works on data without the change, such as with a field it treats as optional.`,
    ).toBe(readFileSync(record, "utf8"))
  })

  it("records only the current version", () => {
    const recorded = existsSync(RECORDS) ? readdirSync(RECORDS) : []

    expect(
      recorded.filter((name) => name !== `${PERSIST_FORMAT_VERSION}.txt`),
    ).toEqual([])
  })
})
