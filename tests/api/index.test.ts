import { describe, expect, it, vi } from "vitest"

import { app } from "../../apps/api/src/app"
import { readBody } from "./contracts"
import { createTestEnv } from "./test-env"

const env = {
  DB: {
    prepare: () => {
      throw new Error("Health route must not query D1")
    },
  } as unknown as D1Database,
}

describe("api base", () => {
  it("responds to the public health route with a liveness response", async () => {
    const response = await app.request("/api/health", {}, env)

    expect(await readBody(response, "GET /api/health", 200)).toEqual({
      ok: true,
    })
  })

  it("answers unknown api routes with a JSON 404", async () => {
    const response = await app.request("/api/x", {}, env)

    expect(response.status).toBe(404)
    expect(await response.json()).toMatchObject({
      code: "ROUTE_NOT_FOUND",
      name: "NotFoundError",
      statusCode: 404,
    })
  })

  it("does not emit the old api identity header", async () => {
    const response = await app.request("/api/auth/session", {}, env)

    expect(response.headers.get("x-weekilo-api")).toBeNull()
  })
})

describe("worker entry", () => {
  it("keeps the scheduled handler that runs the reminders", async () => {
    const { default: worker } = await import("../../apps/api/src/index")
    const { env } = createTestEnv()
    const waitUntil = vi.fn()

    worker.scheduled(
      { scheduledTime: Date.now() } as ScheduledController,
      env,
      { waitUntil } as unknown as ExecutionContext,
    )

    expect(waitUntil).toHaveBeenCalledTimes(1)
    await expect(waitUntil.mock.calls[0][0]).resolves.not.toThrow()
  })
})
