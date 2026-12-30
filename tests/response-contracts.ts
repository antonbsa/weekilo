import * as z from "zod"

import {
  AccountFile,
  JsonImportPreview,
  JsonImportResult,
} from "../contracts/account-file"
import {
  ApiTokenListResponse,
  CreateApiTokenResponse,
} from "../contracts/api-tokens"
import { SessionResponse } from "../contracts/auth"
import { WeeklyDashboard } from "../contracts/dashboard"
import {
  GoalListResponse,
  GoalResponse,
  GoalSaveResponse,
} from "../contracts/goals"
import { ConnectedAppListResponse } from "../contracts/connected-apps"
import { HistoryWeeksPage } from "../contracts/history"
import { OkResponse, SerializedAppError } from "../contracts/http"
import { ConsentDecisionResponse, ConsentResponse } from "../contracts/oauth"
import {
  CollectorMeasurementsResponse,
  CsvImportPreview,
  CsvImportResult,
  MeasurementListResponse,
  MeasurementLookup,
  MeasurementSaveResponse,
} from "../contracts/measurements"
import {
  PushSubscriptionResponse,
  VapidPublicKeyResponse,
} from "../contracts/push"
import { TrendsResponse } from "../contracts/trends"
import {
  CollectorWaterResponse,
  WaterContainerListResponse,
  WaterContainerResponse,
  WaterLogResponse,
  WaterTodayResponse,
} from "../contracts/water"

/**
 * The JSON body contract of each success status of every route of `app`; an error status of any route is a `SerializedAppError`.
 * A route without a JSON body (redirect, HTML, CSV, Markdown, MCP's own protocol) has an empty entry.
 */
export const RESPONSE_CONTRACTS = {
  "GET /api/health": { 200: OkResponse },
  "GET /import-format.md": {},
  "ALL /mcp": {},
  "ALL /.well-known/oauth-protected-resource/mcp": {},
  "ALL /.well-known/oauth-authorization-server": {},
  "ALL /oauth/token": {},
  "ALL /oauth/register": {},
  "GET /api/oauth/consent": { 200: ConsentResponse },
  "POST /api/oauth/consent": { 200: ConsentDecisionResponse },
  "GET /api/auth/github": {},
  "GET /api/auth/github/callback": {},
  "GET /api/auth/google": {},
  "GET /api/auth/google/callback": {},
  "GET /api/auth/session": { 200: SessionResponse },
  "POST /api/auth/logout": { 200: OkResponse },
  "POST /api/auth/dev-login": { 200: SessionResponse },
  "POST /api/client-errors": { 200: OkResponse },
  "GET /api/collector/measurements": { 200: CollectorMeasurementsResponse },
  "GET /api/collector/water": { 200: CollectorWaterResponse },
  "GET /api/measurements": { 200: MeasurementListResponse },
  "GET /api/measurements/by-date/:date": { 200: MeasurementLookup },
  "PUT /api/measurements/by-date/:date": { 200: MeasurementSaveResponse },
  "DELETE /api/measurements/:id": { 200: OkResponse },
  "GET /api/dashboard/weekly": { 200: WeeklyDashboard },
  "GET /api/goal": { 200: GoalResponse },
  "PUT /api/goal": { 200: GoalSaveResponse },
  "DELETE /api/goal": { 200: OkResponse },
  "GET /api/goals": { 200: GoalListResponse },
  "DELETE /api/goals/:id": { 200: OkResponse },
  "GET /api/history/weeks": { 200: HistoryWeeksPage },
  "GET /api/trends": { 200: TrendsResponse },
  "GET /api/export/csv": {},
  "GET /api/export/json": { 200: AccountFile },
  "POST /api/import/csv/preview": { 200: CsvImportPreview },
  "POST /api/import/csv": { 200: CsvImportResult },
  "POST /api/import/json/preview": { 200: JsonImportPreview },
  "POST /api/import/json": { 200: JsonImportResult },
  "PATCH /api/me": { 200: SessionResponse },
  "DELETE /api/me": { 200: OkResponse },
  "GET /api/push/vapid-public-key": { 200: VapidPublicKeyResponse },
  "POST /api/push-subscriptions": { 200: PushSubscriptionResponse },
  "DELETE /api/push-subscriptions": { 200: OkResponse },
  "GET /api/water/containers": { 200: WaterContainerListResponse },
  "POST /api/water/containers": { 201: WaterContainerResponse },
  "PATCH /api/water/containers/:id": { 200: WaterContainerResponse },
  "DELETE /api/water/containers/:id": { 200: OkResponse },
  "PUT /api/water/containers/:id/default": { 200: OkResponse },
  "PUT /api/water/logs/:id": { 200: WaterLogResponse },
  "DELETE /api/water/logs/:id": { 200: OkResponse },
  "GET /api/water/today": { 200: WaterTodayResponse },
  "GET /api/connected-apps": { 200: ConnectedAppListResponse },
  "DELETE /api/connected-apps/:id": { 200: OkResponse },
  "GET /api/tokens": { 200: ApiTokenListResponse },
  "POST /api/tokens": { 201: CreateApiTokenResponse },
  "DELETE /api/tokens/:id": { 200: OkResponse },
} as const satisfies Record<string, Partial<Record<number, z.ZodType>>>

/** A `METHOD /path` key of `app`, as `app.routes` lists it. */
export type ResponseRoute = keyof typeof RESPONSE_CONTRACTS

/** The registry's route that answers `path`, preferring a literal path over one with parameters. */
export function routeOf(method: string, path: string) {
  const segments = path.split("/")

  return (Object.keys(RESPONSE_CONTRACTS) as ResponseRoute[])
    .filter((route) => {
      const [verb, pattern = ""] = route.split(" ")
      const parts = pattern.split("/")

      return (
        verb === method &&
        parts.length === segments.length &&
        parts.every(
          (part, index) => part.startsWith(":") || part === segments[index],
        )
      )
    })
    .sort((a, b) => a.split(":").length - b.split(":").length)[0]
}

/** The contract of `route`'s body at `status`; none for a status the route never answers. */
export function contractOf(
  route: ResponseRoute,
  status: number,
): z.ZodType | undefined {
  const contracts: Partial<Record<number, z.ZodType>> =
    RESPONSE_CONTRACTS[route]

  return status >= 400 ? SerializedAppError : contracts[status]
}
