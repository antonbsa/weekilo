import { afterEach, describe, expect, it, vi } from "vitest"

import { app } from "../../apps/api/src/app"
import type { ClientErrorReport } from "../../contracts/client-errors"
import { readBody } from "./contracts"
import { createTestEnv, TEST_ORIGIN } from "./test-env"

const report: ClientErrorReport = {
  frames: ["index-B1x_9.js:12:3456"],
  kind: "crash",
  name: "TypeError",
  path: "/entry",
}

function setup() {
  const { env, signIn } = createTestEnv()
  const cookie = signIn("ana")
  const log = vi.spyOn(console, "error").mockImplementation(() => {})
  const send = (body: unknown, headers: Record<string, string> = { cookie }) =>
    app.request(
      "/api/client-errors",
      {
        body: JSON.stringify(body),
        headers: {
          "content-type": "application/json",
          origin: TEST_ORIGIN,
          ...headers,
        },
        method: "POST",
      },
      env,
    )

  return { log, send }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe("POST /api/client-errors", () => {
  it("logs where the app broke, without naming the account", async () => {
    const { log, send } = setup()

    await readBody(await send(report), "POST /api/client-errors", 200)

    expect(log.mock.calls).toEqual([[{ clientError: report }]])
  })

  it("logs nothing for a signed-out caller", async () => {
    const { log, send } = setup()

    await readBody(await send(report, {}), "POST /api/client-errors", 401)

    expect(log).not.toHaveBeenCalled()
  })

  // The log is where personal data would end up, so nothing but a code position may get in.
  it.each([
    ["a message", { ...report, message: "Slept badly" }],
    ["a value in the name", { ...report, name: "80.5 kg" }],
    ["a date in the path", { ...report, path: "/entry/2026-06-10" }],
    ["text in a frame", { ...report, frames: ["Slept badly"] }],
    ["too many frames", { ...report, frames: Array(6).fill("a.js:1:1") }],
  ])("refuses %s and logs nothing", async (_, body) => {
    const { log, send } = setup()

    await readBody(await send(body), "POST /api/client-errors", 400)

    expect(log).not.toHaveBeenCalled()
  })
})
