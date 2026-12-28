import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { describeClientError } from "../../apps/web/src/lib/client-error"
import { ClientErrorReport } from "../../contracts/client-errors"
import { ApiError, UnauthorizedError } from "../../infra/errors"

const CHROME = `TypeError: Cannot read properties of undefined (reading 'kg')
    at Xy (https://weekilo.test/assets/index-B1x_9.js:12:3456)
    at https://weekilo.test/assets/index-B1x_9.js:9:10`
const SAFARI = `Xy@https://weekilo.test/assets/index-B1x_9.js:12:3456
@https://weekilo.test/assets/index-B1x_9.js:9:10`
const FRAMES = ["index-B1x_9.js:12:3456", "index-B1x_9.js:9:10"]

const failure = (
  stack = CHROME,
  error: Error = new TypeError("Cannot read properties of undefined"),
) => Object.assign(error, { stack })

describe("describeClientError", () => {
  it.each([
    ["Chrome", CHROME],
    ["Safari", SAFARI],
  ])("says where the app broke, from a %s stack", (_, stack) => {
    expect(describeClientError("uncaught", failure(stack), "/entry")).toEqual({
      frames: FRAMES,
      kind: "uncaught",
      name: "TypeError",
      path: "/entry",
    })
  })

  it("leaves out the message, which can quote what the user typed", () => {
    const error = failure(
      `SyntaxError: Unexpected token 'S', "Slept badly" is not valid JSON
    at JSON.parse (<anonymous>)
    at Xy (https://weekilo.test/assets/index-B1x_9.js:12:3456)`,
      new SyntaxError(`Unexpected token 'S', "Slept badly" is not valid JSON`),
    )
    const report = describeClientError("crash", error, "/entry")

    expect(JSON.stringify(report)).not.toContain("Slept")
    expect(report?.frames).toEqual([FRAMES[0]])
  })

  it("always fits the contract, whatever was thrown and wherever", () => {
    const odd = Object.assign(new Error("x"), {
      name: "ana@example.com 80.5",
      stack: `${CHROME}\n${CHROME}\n${CHROME}`,
    })

    for (const thrown of [odd, "text", null, undefined, { weightKg: 80 }]) {
      const report = describeClientError("crash", thrown, "/x/2026-06-10")

      expect(ClientErrorReport.safeParse(report).error).toBeUndefined()
      expect(report).toMatchObject({ name: "UnknownError", path: "/" })
    }
  })

  it.each([
    ["an API answer", new ApiError(new UnauthorizedError().toJSON())],
    ["Chrome offline", new TypeError("Failed to fetch")],
    ["Safari offline", new TypeError("Load failed")],
    [
      "Firefox offline",
      new TypeError("NetworkError when attempting to fetch resource."),
    ],
    ["a cancelled request", new DOMException("Aborted", "AbortError")],
  ])("ignores %s, which the app is written to meet", (_, error) => {
    expect(describeClientError("sync", failure(CHROME, error), "/")).toBeNull()
  })

  it("reports a bug in the sync, though it is a TypeError like a lost connection", () => {
    expect(describeClientError("sync", failure(), "/")?.kind).toBe("sync")
  })

  it("ignores what a browser extension throws on the page", () => {
    expect(
      describeClientError(
        "uncaught",
        failure("Error: x\n    at chrome-extension://abc/content.js:1:2"),
        "/",
      ),
    ).toBeNull()
  })
})

describe("reportClientError", () => {
  const send = vi.fn(async () => Response.json({ ok: true }))

  beforeEach(() => {
    vi.resetModules()
    vi.stubGlobal("fetch", send)
    vi.stubGlobal("location", { pathname: "/history" })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    send.mockClear()
  })

  const loadReporter = async () =>
    (await import("../../apps/web/src/api/client-errors")).reportClientError

  it("sends each place once and stops after five", async () => {
    const report = await loadReporter()

    report("crash", failure())
    report("crash", failure())
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith(
      "/api/client-errors",
      expect.objectContaining({
        body: JSON.stringify({
          frames: FRAMES,
          kind: "crash",
          name: "TypeError",
          path: "/history",
        }),
        keepalive: true,
        method: "POST",
      }),
    )

    for (let line = 1; line <= 10; line++) {
      report("uncaught", failure(`/assets/index-a.js:${line}:1`))
    }

    expect(send).toHaveBeenCalledTimes(5)
  })

  it("stays silent when the report can't be sent", async () => {
    const report = await loadReporter()

    send.mockRejectedValueOnce(new TypeError("Failed to fetch"))

    expect(() => report("crash", failure())).not.toThrow()
  })
})
