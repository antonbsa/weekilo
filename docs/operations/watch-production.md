# Watch Production

Use this page to be told when production fails, and to find the line of code behind an alert. The design is in [ADR 0080](../decisions/0080-report-where-the-app-breaks-without-data.md); what to do once something is broken is in [Incident](incident.md).

| Fails                                               | Told by                             |
| --------------------------------------------------- | ----------------------------------- |
| A request, a job or a push, in the Worker           | Workers Issues                      |
| A screen or a background sync, in the web app       | Workers Issues, as a `clientError`  |
| The cron trigger stops, or a job fails every minute | The heartbeat monitor               |
| The backup or a deploy                              | GitHub's email about the failed run |

## Prerequisites

- Access to the Cloudflare dashboard, and Wrangler authenticated for the account.
- An account at a monitor that alerts when an expected call doesn't come, such as [Healthchecks.io](https://healthchecks.io).

## Steps

1. **Alert on errors.** In the dashboard, open **Issues → Automations** and create one for the `weekilo` Worker that notifies a channel you read. Deploys keep Issues on through `[env.*.observability.issues]` in `apps/api/wrangler.toml`.
2. **Create the heartbeat monitor.** Its period is 1 minute and its grace 10 minutes, so one failed minute doesn't alert. Copy its ping address, which is a credential: whoever holds it can fake the heartbeat.
3. **Give the address to production.** The command prompts for it. Preview has no cron, so it needs none.

   ```sh
   cd apps/api
   npx wrangler secret put CRON_HEARTBEAT_URL --env production
   ```

## Find The Line Behind A Client Error

A `clientError` log carries positions such as `index-C6rc6v0-.js:49:379652`, innermost first.

1. Build the released commit with source maps, outside `apps/web/dist` so they are never deployed. Add `--mode preview` for an error from preview.

   ```sh
   git worktree add /tmp/weekilo-release <tag>
   cd /tmp/weekilo-release && npm ci
   cd apps/web && npx vite build --sourcemap --outDir /tmp/weekilo-maps --emptyOutDir
   ```

2. The file name in the log must be in `/tmp/weekilo-maps/assets`. Another name means another release.
3. Translate the positions:

   ```sh
   node -e 'const { readFileSync } = require("fs"); const { SourceMap } = require("module"); for (const frame of process.argv.slice(1)) { const [file, line, column] = frame.split(":"); const map = new SourceMap(JSON.parse(readFileSync(`/tmp/weekilo-maps/assets/${file}.map`, "utf8"))); const at = map.findEntry(line - 1, column - 1); console.log(`${at.originalSource}:${at.originalLine + 1}`) }' index-C6rc6v0-.js:49:379652
   ```

4. Remove the worktree: `git worktree remove /tmp/weekilo-release`.

## Check

- **Errors.** In preview, signed in, run this in the browser's console. A `clientError` named `TestError` shows up in the `weekilo-preview` logs and as an issue. An automation that covers preview also notifies.

  ```js
  fetch("/api/client-errors", {
    body: JSON.stringify({
      frames: [],
      kind: "crash",
      name: "TestError",
      path: "/",
    }),
    headers: { "content-type": "application/json" },
    method: "POST",
  })
  ```

- **Heartbeat.** The monitor shows a call each minute. To see it alert, delete the secret (`npx wrangler secret delete CRON_HEARTBEAT_URL --env production`), wait past the grace and set it again.

## When It Fails

| Symptom                                      | Cause                                                                         | Fix                                                                                              |
| -------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| The monitor alerts, and the logs show errors | A job fails every minute; the log names it in `job`                           | Fix the job. The others keep running.                                                            |
| The monitor alerts, and the logs are empty   | The cron trigger isn't firing                                                 | Check **Workers → `weekilo` → Settings → Triggers**, then [Deploy manually](deploy-manually.md). |
| The monitor alerts, but reminders arrive     | The monitor refused or missed the calls; the log has the `cron-heartbeat` job | Check the address and the monitor's status, and set the secret again.                            |
| Issues stay empty after an error             | A deploy without the `issues` key turned them off                             | Restore the key in `wrangler.toml` and deploy.                                                   |
