import { Hono, type Context } from "hono"

import type {
  AccountFile,
  JsonImportPreview,
  JsonImportResult,
} from "@contracts/account-file"
import type { AppEnv } from "../../types"
import { exportAccount } from "./export-account"
import { importAccount, previewAccountImport } from "./import-account"
import { parseAccountFile } from "./parse-account-file"

export const jsonExportRoutes = new Hono<AppEnv>()

jsonExportRoutes.get("/json", async (c) => {
  const file = await exportAccount(c.get("repositories"))

  c.header("content-disposition", 'attachment; filename="weekilo-export.json"')

  return c.json(file satisfies AccountFile)
})

export const jsonImportRoutes = new Hono<AppEnv>()

/** The request body is the file itself. */
async function readFile(c: Context<AppEnv>) {
  return parseAccountFile(await c.req.json().catch(() => null))
}

jsonImportRoutes.post("/json/preview", async (c) => {
  const preview = await previewAccountImport(
    c.get("repositories"),
    await readFile(c),
  )

  return c.json(preview satisfies JsonImportPreview)
})

jsonImportRoutes.post("/json", async (c) => {
  const result = await importAccount(c.get("repositories"), await readFile(c))

  return c.json(result satisfies JsonImportResult)
})
