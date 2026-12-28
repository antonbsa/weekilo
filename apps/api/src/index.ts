import { app } from "./app"
import { runScheduledJobs } from "./features/reminders/scheduled-jobs"
import type { AppBindings } from "./types"

export default {
  fetch: app.fetch,
  scheduled(controller, env, ctx) {
    ctx.waitUntil(runScheduledJobs(env, new Date(controller.scheduledTime)))
  },
} satisfies ExportedHandler<AppBindings>
