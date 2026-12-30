# Set Up Preview

Use this page to create the preview environment from nothing: its D1 database, its Worker and the repository credentials the deploy workflows need. What an environment is made of is in [configuration](../reference/configuration.md#environments); how deploys use it is in [Delivery](../architecture/delivery.md).

## Prerequisites

- A Cloudflare account and Wrangler authenticated for it ([Deploy manually](deploy-manually.md#prerequisites)).
- Admin access to the GitHub repository.
- An environment's OAuth apps and VAPID pair, or the means to create them ([Set an environment's secrets](set-secrets.md)).

## Steps

1. Create the database, from `apps/api`.

   ```sh
   npx wrangler d1 create weekilo-preview
   ```

2. Put the printed `database_id` in `[[env.preview.d1_databases]]` in `apps/api/wrangler.toml`, replacing the placeholder, and commit it.
3. Set the preview secrets ([Set an environment's secrets](set-secrets.md)); this also creates the `weekilo-preview` Worker.
4. Create the three GitHub environments, each limited to the refs it deploys from, and give each one the two Cloudflare secrets. `gh secret set` asks for the value.

   ```sh
   allow() { # environment, ref pattern, branch or tag
     gh api -X PUT "repos/{owner}/{repo}/environments/$1" -F 'deployment_branch_policy[protected_branches]=false' -F 'deployment_branch_policy[custom_branch_policies]=true'
     gh api -X POST "repos/{owner}/{repo}/environments/$1/deployment-branch-policies" -f name="$2" -f type="$3"
     gh secret set CLOUDFLARE_ACCOUNT_ID --env "$1"
     gh secret set CLOUDFLARE_API_TOKEN --env "$1"
   }
   allow production 'v*' tag
   allow preview main branch
   allow backup main branch
   ```

   The token needs the account permissions **Workers Scripts: Edit** and **D1: Edit**: the workflows list Worker secrets, apply D1 migrations, read the Time Travel bookmark, export production D1 for the backup and deploy both Workers.

5. Delete any copy of those secrets kept at the repository level (`gh secret list`, then `gh secret delete <NAME>`), which a workflow on any branch could read.
6. Merge to `main`. The first deploy applies every migration to the empty database and creates the `OAUTH_KV` namespace, since its binding has no `id`. In its log, check that Wrangler did not print `Skipping automatic provisioning`: that means the API token can't manage KV. Then add **Workers KV Storage: Edit** to the token and run the deploy again, or create the namespace yourself from `apps/api` with `npx wrangler kv namespace create weekilo-preview-oauth-kv` and add the printed `id` to `[[env.preview.kv_namespaces]]`. The same applies to production's first release.

## Check

`gh secret list --env preview` shows both secrets, `gh secret list` shows none, `npm run check-secrets:preview` prints `All required secrets present for --env preview.`, and the `Deploy preview` run succeeds and serves the app at the Worker's `workers.dev` URL.

## When It Fails

| Symptom                                     | Cause                                                       | Fix                                                                        |
| ------------------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------- |
| The deploy fails at the secrets check       | A secret is missing in the environment                      | The log names it; set it ([Set an environment's secrets](set-secrets.md)). |
| The run stops before its first step         | The environment doesn't allow the branch or tag             | Fix the environment's rule (step 4).                                       |
| Migrations fail with an authorization error | The API token lacks **D1: Edit**                            | Edit the token's permissions, or create one that has both.                 |
| The deploy fails on the `OAUTH_KV` binding  | No namespace could be created or bound                      | See step 6.                                                                |
| The deploy can't find the database          | `database_id` is still the placeholder, or wasn't committed | Put the id from step 1 in `wrangler.toml` and push.                        |
