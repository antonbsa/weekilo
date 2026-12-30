# Agent Access

How an AI agent or script reads an account's data, and changes its goal, without a browser session. Part of the [architecture overview](overview.md).

## Responsibility

Let a user hand an external client access to their own measurements, goals and daily water totals, and let them take it back. There are two doors, the collector routes for scripts and the MCP server for chat clients, and two kinds of credential: a personal token, which opens both, and the connection of an app the user signed in to, which opens only the MCP server. Only a connected app writes, and only the goal.

## How It Works

- **Personal tokens.** In Settings a user creates a named token, shown once; only its SHA-256 and its last four characters are stored. A user holds at most three, with unique names. Creating and revoking need a browser session: a token can never manage tokens.
- **Connected apps.** A client that is given only the `/mcp` address connects by OAuth ([ADR 0085](../decisions/0085-connect-mcp-clients-by-signing-in.md)). The Worker is the authorization server, using `@cloudflare/workers-oauth-provider`, and keeps clients, connections and token hashes in Workers KV. A client names itself with a metadata document (CIMD) or registers itself; both use PKCE.
- **Consent.** The client opens `/authorize` in the user's browser. A signed-out user signs in first and returns there ([auth and sessions](auth-and-sessions.md)). The page shows the app's name, the domain that served its metadata document or "name unverified", the host that receives the access, that the app can read and change the user's data, that for now it can change only the goal, and a warning when that host is this computer. Refusing sends the client `access_denied` and nothing else.
- **Lifetime.** An access token lasts an hour and the client renews it with its refresh token. A connection ends after 30 days without a renewal, with no maximum age while it is used.
- **Listing and revoking.** Settings lists the account's connections with the app's name, kept with the connection when the user allows it, and the date. Revoking one deletes its grant and tokens from KV and leaves the rest alone. Both need a browser session, so a connected app can't manage connections.
- **One 401.** `/mcp` accepts `Authorization: Bearer` with either credential. A missing, malformed, unknown, expired or revoked one gets the same 401, whose `WWW-Authenticate` header points at the resource metadata, so the response never says which case it was. The collector accepts only personal tokens and answers its own single 401 ([ADR 0047](../decisions/0047-read-only-collector-endpoint-authorized-by-personal-tokens.md)).
- **Collector routes.** JSON listings, optionally between two dates, oldest first: the account's measurements, with an explicit field list so the contract changes only on purpose, and its water total per date ([ADR 0064](../decisions/0064-water-intake-with-pace-reminders.md)). Only totals leave the app, never single logs or containers, and they do so even with Water off.
- **MCP server.** Served over Streamable HTTP on the same Worker, stateless: each request builds a fresh server for the credential's account, with no session store. It offers tools that list measurements and water totals, each backed by the same function as its collector route so both return the same data, a tool that lists goals, plus the CSV format description as a resource and a prompt that converts a spreadsheet ([ADR 0048](../decisions/0048-read-only-mcp-server-authorized-by-personal-tokens.md)).
- **Changing the goal.** A connected app also gets `save_goal`, which adjusts the active goal or starts a new one, and `end_goal` ([ADR 0088](../decisions/0088-let-connected-apps-change-the-goal.md)). They call the same functions as the goal routes, so the app's rules decide, and answer with the goal as it was before. A personal token neither sees nor can call them. They are declared as destructive writes, for the client to ask the user before running them: Weekilo adds no approval of its own.
- **Separation from the session.** The session cookie does not authorize either door, and neither credential authorizes any other route, so export, import, every other write and the management of tokens and connections stay behind the session.
- **Deleting the account.** Its tokens go with the D1 rows, and its connections are then revoked in KV. If that fails, the deletion still stands: a connection whose account is gone is refused, and is revoked at its next renewal.

```mermaid
sequenceDiagram
    participant C as Client
    participant B as Browser
    participant W as Worker
    participant K as KV
    participant D as D1
    C->>W: Calls /mcp without a credential
    W-->>C: 401 pointing at the resource metadata
    C->>W: Reads the metadata, registers if it has to
    C->>B: Opens /authorize with a PKCE challenge
    B->>W: Signs in if needed, asks what to show
    W->>K: Stores the validated request, bound to this browser
    B->>W: Allow
    W->>K: Creates the connection
    W-->>B: Redirects to the client with a code
    C->>W: Exchanges the code and the PKCE verifier
    W->>K: Stores the token hashes
    C->>W: Calls /mcp with the access token
    W->>K: Finds the connection
    W->>D: Reads the account's data, or saves its goal
    W-->>C: MCP result
```

## Failure Modes

| Failure                                       | What handles it                                                                                                                                 |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| A leaked personal token                       | The owner revokes it in Settings and it stops on the next request; the other tokens keep working                                                |
| A connected app that should lose access       | The owner revokes it in Settings; it also ends after 30 idle days, and the operator can remove it in KV ([Incident](../operations/incident.md)) |
| A goal change the rules refuse                | The MCP tool returns an error result with the app's reason, and nothing changes                                                                 |
| An invalid date filter                        | The collector answers a validation error; the MCP tool returns an error result instead of a protocol error                                      |
| A client that sends a wrong or missing header | A 401 before any MCP handling                                                                                                                   |
| A consent left open, answered twice or stale  | It lasts 10 minutes, works once and only in the browser that opened it; the client starts again                                                 |
| KV is unavailable                             | Connected apps fail with a server error and can't connect; the app and personal tokens keep working                                             |

## Known Limits

- A personal token has no scopes or expiry, and anyone holding it reads every measurement, goal and daily water total of its owner.
- A connected app has no scopes either: it gets every tool the server offers, the goal's included.
- A goal changed by an agent carries no mark of it, and a client set to run tools without asking changes the goal without asking.
- An app's name in Settings is its own claim, and two connections of the same app differ only by their date.
- Client registration is public and has no rate limit; a request is capped at 16 KB, and abuse consumes KV's daily write allowance.
- A revocation can take about a minute to be seen everywhere, since KV is eventually consistent.
- The collector routes return the whole range without pagination.
