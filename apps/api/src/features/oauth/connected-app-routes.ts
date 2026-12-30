import { Hono } from "hono"

import type { ConnectedAppListResponse } from "@contracts/connected-apps"
import type { OkResponse } from "@contracts/http"
import type { AppEnv } from "../../types"
import { listConnections, revokeConnection } from "./connections"

// Mounted behind requireSession: a connected app never manages connections.
export const connectedAppRoutes = new Hono<AppEnv>()

connectedAppRoutes.get("/", async (c) => {
  const body = await listConnections(c.env, c.req.url, c.get("userId"))

  return c.json(body satisfies ConnectedAppListResponse)
})

connectedAppRoutes.delete("/:id", async (c) => {
  await revokeConnection(c.env, c.req.url, c.get("userId"), c.req.param("id"))

  return c.json({ ok: true } satisfies OkResponse)
})
