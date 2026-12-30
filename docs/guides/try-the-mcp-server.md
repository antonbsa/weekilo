# Try The MCP Server

Use this page to connect an MCP client to your local server, with a personal token or by signing in, and call its tools. For what the server offers see the [API contract](../reference/api-contract.md#mcp) and [Agent access](../architecture/agent-access.md).

## Prerequisites

- The app runs locally and you are signed in ([Run locally](run-locally.md)).
- For the token way, a personal API token: create one in Settings > AI agents and copy it, since it is shown once.

## Steps

1. Start the MCP Inspector.

   ```sh
   npx @modelcontextprotocol/inspector
   ```

2. Connect with the **Streamable HTTP** transport to `http://localhost:5173/mcp`, and add the header `Authorization: Bearer <token>`.
3. Open the Tools, Resources and Prompts tabs, and run `list_measurements`.
4. To connect by signing in instead, remove the header and connect again: the Inspector reads the OAuth metadata, registers itself and opens the consent page at `http://localhost:5173/authorize`. Sign in as dev if asked, then allow. Local connections are kept in the local KV under `.wrangler`.
5. Connected this way, run `save_goal` with `intent` set to `new`, a `type` and a `targetWeightKg`, then open Home to see the goal. Run it again with `intent` set to `adjust` and only the value to change, and end the goal with `end_goal`. These change the local account's goal.

To use curl instead, send `Accept: application/json, text/event-stream` and your own `User-Agent`, and expect each reply as an SSE `data:` frame.

## Check

The Tools tab lists `list_measurements`, `list_goals` and `list_water_totals`, and running `list_measurements` returns the seeded measurements. Connected by signing in, it also lists `save_goal` and `end_goal`, and each answers with `previousGoal`.

## When It Fails

| Symptom                                                     | Cause                                                                                                         | Fix                                                                                          |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `save_goal` is not listed                                   | The connection uses a personal token, which only reads                                                        | Remove the header and connect by signing in.                                                 |
| 401 with an empty body                                      | The header is missing, or the token is unknown or revoked                                                     | Send `Authorization: Bearer <token>`; create a new token if needed.                          |
| An SDK error about the `Accept` header                      | The SDK rejects a request lacking either media type                                                           | Send `Accept: application/json, text/event-stream`.                                          |
| 405                                                         | A method other than `POST` on `/mcp`                                                                          | Use `POST`.                                                                                  |
| 403 `error code: 1010` against a deployed URL               | Cloudflare blocks the default `urllib` `User-Agent`                                                           | Send any custom `User-Agent`, such as `my-client/1.0`.                                       |
| Allowing an app fails, first with a 500 and then with a 400 | The local dev user was seeded with an id the OAuth library refuses (`dev-seed:user`), and `db:reset` keeps it | Delete the dev account in Settings, run `npm run db:seed`, sign in as dev and connect again. |
