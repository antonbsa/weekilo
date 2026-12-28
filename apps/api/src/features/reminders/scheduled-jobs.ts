import { describeError } from "../../db/describe-error"
import type { AppBindings } from "../../types"
import { runDailyReminder } from "./daily-reminder"
import { runWaterReminder } from "./water-reminder"
import { runWeeklySummary } from "./weekly-summary"

const HEARTBEAT_TIMEOUT_MS = 10_000

const JOBS = {
  "daily-reminder": runDailyReminder,
  "water-reminder": runWaterReminder,
  "weekly-summary": runWeeklySummary,
}

/** Runs every job of the cron trigger, then tells the monitor outside Cloudflare that they ran: a trigger that stops firing leaves nothing in the logs. */
export async function runScheduledJobs(env: AppBindings, now: Date) {
  const finished = await Promise.all(
    Object.entries(JOBS).map(async ([job, run]) => {
      try {
        await run(env, now)

        return true
      } catch (error) {
        console.error({ error: describeError(error), job })

        return false
      }
    }),
  )

  if (env.CRON_HEARTBEAT_URL && finished.every(Boolean)) {
    await sendHeartbeat(env.CRON_HEARTBEAT_URL)
  }
}

async function sendHeartbeat(url: string) {
  // The address is the monitor's only credential, so a failure is logged without it.
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(HEARTBEAT_TIMEOUT_MS),
    })

    if (!response.ok) {
      console.error({ httpStatus: response.status, job: "cron-heartbeat" })
    }
  } catch (error) {
    console.error({ error: describeError(error), job: "cron-heartbeat" })
  }
}
