import { readFileSync } from "node:fs"

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { runDailyReminder } from "../../apps/api/src/features/reminders/daily-reminder"
import { runWaterReminder } from "../../apps/api/src/features/reminders/water-reminder"
import { runWeeklySummary } from "../../apps/api/src/features/reminders/weekly-summary"
import worker from "../../apps/api/src/index"
import type { AppBindings } from "../../apps/api/src/types"
import { createTestEnv } from "./test-env"

vi.mock("../../apps/api/src/features/reminders/daily-reminder")
vi.mock("../../apps/api/src/features/reminders/water-reminder")
vi.mock("../../apps/api/src/features/reminders/weekly-summary")

const NOW = new Date("2026-06-10T10:00:00.000Z")
const HEARTBEAT = "https://monitor.test/secret-id"

const heartbeat = vi.fn(async () => new Response("OK"))
const log = vi.fn()

/** Fires the cron trigger as Workers does, and waits for the work it leaves running. */
async function fireCron(overrides: Partial<AppBindings> = {}) {
  const env = {
    ...createTestEnv().env,
    CRON_HEARTBEAT_URL: HEARTBEAT,
    ...overrides,
  }
  const waiting: Promise<unknown>[] = []

  worker.scheduled(
    { scheduledTime: NOW.getTime() } as ScheduledController,
    env,
    {
      waitUntil: (work: Promise<unknown>) => waiting.push(work),
    } as unknown as ExecutionContext,
  )
  await Promise.all(waiting)

  return env
}

beforeEach(() => {
  vi.stubGlobal("fetch", heartbeat)
  vi.spyOn(console, "error").mockImplementation(log)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
  heartbeat.mockResolvedValue(new Response("OK"))
})

describe("the cron trigger", () => {
  it("fires every minute in production, and nowhere else", () => {
    const config = readFileSync("apps/api/wrangler.toml", "utf8")

    expect(config.match(/^\[.*triggers\]\ncrons = .*$/gm)).toEqual([
      '[env.production.triggers]\ncrons = ["* * * * *"]',
    ])
  })

  it("runs every job at the scheduled minute, then sends the heartbeat", async () => {
    const env = await fireCron()

    for (const job of [runDailyReminder, runWaterReminder, runWeeklySummary]) {
      expect(job).toHaveBeenCalledExactlyOnceWith(env, NOW)
    }
    expect(heartbeat).toHaveBeenCalledExactlyOnceWith(
      HEARTBEAT,
      expect.anything(),
    )
    expect(log).not.toHaveBeenCalled()
  })

  it("logs a job that fails whole by name, runs the others and withholds the heartbeat", async () => {
    vi.mocked(runDailyReminder).mockRejectedValue(
      new Error("D1_ERROR: no such table: push_subscriptions"),
    )
    await fireCron()

    expect(log.mock.calls).toEqual([
      [
        {
          error: {
            cause: "D1_ERROR: no such table: push_subscriptions",
            name: "Error",
          },
          job: "daily-reminder",
        },
      ],
    ])
    expect(runWaterReminder).toHaveBeenCalledOnce()
    expect(runWeeklySummary).toHaveBeenCalledOnce()
    expect(heartbeat).not.toHaveBeenCalled()
  })

  it("runs without a monitor", async () => {
    await fireCron({ CRON_HEARTBEAT_URL: undefined })

    expect(runDailyReminder).toHaveBeenCalledOnce()
    expect(heartbeat).not.toHaveBeenCalled()
    expect(log).not.toHaveBeenCalled()
  })

  it.each([
    ["refuses", () => Promise.resolve(new Response("", { status: 429 }))],
    ["can't be reached", () => Promise.reject(new Error(HEARTBEAT))],
  ])("logs a monitor that %s, never its address", async (_, answer) => {
    heartbeat.mockImplementationOnce(answer)
    await fireCron()

    expect(log).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ job: "cron-heartbeat" }),
    )
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret-id")
  })
})
