---
status: Accepted
area: platform
amends: ["0047", "0048"]
---

# 0085 — Connect MCP Clients by Signing In

## Status

Accepted

## Context

A personal token ([0047](0047-read-only-collector-endpoint-authorized-by-personal-tokens.md), [0048](0048-read-only-mcp-server-authorized-by-personal-tokens.md)) has to be created, copied and pasted into the client's configuration. Chat apps expect to be given only the server's address and to send the user to a sign-in: Claude.ai and ChatGPT do that for connectors, and Claude Code does it for a remote server. That is OAuth as the MCP authorization specification describes it, which makes Weekilo an authorization server for its own `/mcp`. A connected app is meant to read and change the account's data, while a personal token stays read-only.

## Decision

- **The Worker is the authorization server**, built with `@cloudflare/workers-oauth-provider` and a Workers KV namespace per environment, bound as `OAUTH_KV`. It serves discovery, client registration, token, refresh and revocation; `/mcp` is its protected resource. The library's two roles are mounted as routes of the app, instead of wrapping the Worker, so the scheduled handler and the other routes stay as they are.
- **Clients identify themselves** by a client ID metadata document (CIMD) or by dynamic registration. Both are offered because Claude and ChatGPT prefer the former and other clients only know the latter. CIMD needs the `global_fetch_strictly_public` compatibility flag.
- **Consent is a page of the web app**, at `/authorize`, behind the session. It shows the app's name, the domain that served its metadata document or that the name is unverified, the host that receives the access, that the app can read and change the user's data, and a warning when that host is the user's own computer. The answer goes through the session API with its CSRF check, and grants the request the server stored when the page opened, bound to that browser and usable once. No page may be framed.
- **Signing in returns to the consent page.** A signed-out user signs in first; the server accepts only the consent page of its own origin as the return path.
- **A connection ends after 30 days without use.** Access tokens last an hour, and each refresh renews the 30 days, with no maximum age.
- **`/mcp` accepts a connected app's token or a personal token**, and nothing else accepts the former: the collector and the session routes don't. Every missing, unknown, expired or revoked credential gets the same 401 with a `WWW-Authenticate` header pointing at the resource metadata, which amends 0048.
- **Deleting an account revokes its connections.** The rows in D1 go first, so access stops even if KV fails: a token of an account that no longer exists is refused, and its next refresh revokes the connection.

## Consequences

- A user connects Claude.ai, Claude Code or ChatGPT with only the address, and each member of a shared workspace signs in to their own account.
- A second store holds state: KV, which is not backed up. Losing it disconnects every app, and each is connected again by signing in. A restore of D1 doesn't bring a revoked connection back.
- KV is eventually consistent, so a revocation can take up to about a minute to reach every location.
- Registration is public, as the protocol requires, with no rate limit: a request body is capped at 16 KB, and abuse costs KV writes, which the free plan limits per day.
- An app's name is its own claim. Only a metadata document proves a domain, and even that says nothing about what runs on the user's computer, hence the loopback warning.
- There are no scopes: a connected app gets everything the server offers. The tools still only read; tools that write, and a list of connected apps in Settings, are later work.
- Alternatives not taken: writing the authorization server by hand (security code with no reason to own it); an external identity provider (another vendor and account mapping for one resource); storing the grants in D1 (the library stores in KV); wrapping the Worker in the library's `OAuthProvider` (it answers each kind of bad token differently for personal tokens, and takes over `fetch`); personal tokens through `resolveExternalToken` (the same difference in answers).
