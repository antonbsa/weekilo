import { Hono } from "hono"

import type { AccountFile } from "@contracts/account-file"
import type { AppEnv } from "../../types"
import { exportAccount } from "./export-account"

export const jsonExportRoutes = new Hono<AppEnv>()

jsonExportRoutes.get("/json", async (c) => {
  const file = await exportAccount(c.get("repositories"))

  c.header("content-disposition", 'attachment; filename="weekilo-export.json"')

  return c.json(file satisfies AccountFile)
})
