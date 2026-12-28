import { Hono } from "hono"

import { ClientErrorReport } from "@contracts/client-errors"
import type { OkResponse } from "@contracts/http"
import { parseBody } from "../../http/request-validation"
import type { AppEnv } from "../../types"

export const clientErrorRoutes = new Hono<AppEnv>()

// Behind the session so strangers can't fill the log, which leaves out whose session it was.
clientErrorRoutes.post("/", async (c) => {
  console.error({
    clientError: await parseBody(c, ClientErrorReport, "VALIDATION_FAILED"),
  })

  return c.json({ ok: true } satisfies OkResponse)
})
