# Incident

Use this page when production is broken, wrong or losing data. It leads with the fastest way to stop the damage, then says where to look. Production is the `weekilo` Worker and the `weekilo-prod` D1 database ([configuration](../reference/configuration.md#environments)); how the pipeline is built is in [Delivery](../architecture/delivery.md).

## Prerequisites

- Wrangler authenticated for the account (`npx wrangler login`), and `gh` authenticated for the repository.
- Every `wrangler` command in these runbooks runs from `apps/api`.

## Steps

Stop the damage first; find the cause afterwards.

1. **A bad release.** Publish a new release, with the next patch version, whose target is the last good commit ([Cut a release](cut-a-release.md)). The release deploy goes straight on when that commit is green on `main`; one without a result there runs the checks first, which adds a few minutes. If the release also ran a migration that damaged data, do step 3 as well.
2. **The daily reminder misfires.** Disable the cron: set `crons = []` under `[env.production.triggers]` in `apps/api/wrangler.toml` and deploy by hand ([Deploy manually](deploy-manually.md)). Restore the line afterwards.
3. **Data is wrong or missing.** Restore the database to just before the damage: [Restore to a point in time](restore-to-a-point-in-time.md) within 30 days, [Undo a bad migration](undo-a-bad-migration.md) after a bad release, or [Restore from the off-site dump](restore-from-the-off-site-dump.md) when the database or the account is gone. Each one has a step that removes the sessions and API tokens revoked since the restore point; don't skip it, or a leaked token the owner revoked works again.
4. **A secret leaked.** Create a new value at the provider, then set it with `npx wrangler secret put <NAME> --env production` ([Set an environment's secrets](set-secrets.md)). What each rotation affects is in the Check of that page.
5. **A connected app must lose access now.** The account's owner revokes it in Settings > AI agents. When they can't, do it here: connections are in KV, not D1. Find the account's id (`SELECT id FROM users WHERE email = '…'`), then delete its token and connection keys. **Writes to production:** the account's apps have to be connected again.

   ```sh
   npx wrangler kv key list --binding OAUTH_KV --env production --remote --prefix "token:<user id>:" | jq '[.[].name]' > keys.json
   npx wrangler kv key list --binding OAUTH_KV --env production --remote --prefix "grant:<user id>:" | jq '[.[].name]' >> keys.json
   jq -s add keys.json > all-keys.json
   npx wrangler kv bulk delete all-keys.json --binding OAUTH_KV --env production --remote
   rm keys.json all-keys.json
   ```

   To disconnect every account, use the prefixes `token:` and `grant:`. It takes about a minute to be seen everywhere.

6. **Look where it broke.**

   | Look at                                                                            | Shows                                                                                                                                                         |
   | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | Cloudflare dashboard → Issues                                                      | Errors grouped, with when each one started                                                                                                                    |
   | Cloudflare dashboard → Workers → `weekilo` → Logs (observability is on)            | Request errors and exceptions of the Worker, and where the web app broke (`clientError`, [read one](watch-production.md#find-the-line-behind-a-client-error)) |
   | The heartbeat monitor                                                              | Since when the scheduled jobs stopped running                                                                                                                 |
   | `gh run list --workflow deploy-release.yaml`, then `gh run view <id> --log-failed` | Whether the last deploy checked, migrated and deployed                                                                                                        |
   | The deploy run's job summary, "D1 bookmark before migrations"                      | The restore point taken before the last migrations                                                                                                            |
   | `gh run list --workflow backup-d1.yaml`                                            | Whether the daily off-site copy is still being made                                                                                                           |
   | `curl https://weekilo.antonbsa.dev/api/health`                                     | Whether the Worker answers at all                                                                                                                             |

## Check

`/api/health` answers `{ "ok": true }`, you can sign in and open History, and the latest measurement is the one you expect. After a restore, run the count query from its runbook.

## When It Fails

| Symptom                                       | Cause                                                    | Fix                                                                                                                                                                                  |
| --------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The rollback release fails before deploying   | A check, a secret or a migration failed in the job       | Read the failed step: `check-secrets` names a missing secret ([Set an environment's secrets](set-secrets.md)). If the checks are the problem, [Deploy manually](deploy-manually.md). |
| The restore rejects the timestamp or bookmark | The point is older than 30 days or malformed             | Run `npx wrangler d1 time-travel info DB --env production`, pick a listed point, or use the off-site dump.                                                                           |
| Wrangler can't authenticate                   | No login, or an API token without Workers, D1 or KV edit | `npx wrangler login`, or set `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.                                                                                                     |
| `--remote` without `--env production` fails   | The top level targets a placeholder database on purpose  | Add `--env production`.                                                                                                                                                              |
