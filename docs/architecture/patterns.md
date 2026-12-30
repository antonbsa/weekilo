# Architecture patterns

<!-- architecture-audit register -->

The patterns in force: where code goes and what may depend on what. Each source holds the why.

Last audit: 8bd8db3c (2026-12-27)

## Each app imports only itself and the shared root code

- **Rule**: `apps/web` and `apps/api` never import each other. Both reach root shared code through `@domain/*`, `@contracts/*` and `@errors`, and the web imports contracts as types only, so zod stays out of its bundle.
- **Scope**: `apps/web/src/**`, `apps/api/src/**`
- **Source**: [ADR 0059](../decisions/0059-web-source-layout-and-conventions.md)
- **Check**: `eslint.config.mjs`
- **Revisit when**: a third deployable needs code that only one app has.
- **Exceptions**: none

## The domain is pure

- **Rule**: `domain/` holds rules, limits and calculations as functions of their arguments: no clock, I/O, framework or zod. It imports only itself and, as types, `contracts/`; `contracts/` may import domain values to build its schemas.
- **Scope**: `domain/**`, `contracts/**`
- **Source**: this register, a practice every file follows
- **Check**: `eslint.config.mjs`
- **Revisit when**: a domain function needs a value, not a type, from `contracts/`.
- **Exceptions**: none

## A rule both sides apply is written once, in the domain

- **Rule**: A limit, default, conversion, comparison or validation that the web and the API (or a scheduled job) both apply lives in `domain/`, and each side calls it.
- **Scope**: `domain/**`, `apps/web/src/lib/**`, `apps/web/src/routes/**/lib/**`, `apps/api/src/features/**`
- **Source**: [ADR 0039](../decisions/0039-compute-weekly-variation-in-the-ui.md), [ADR 0046](../decisions/0046-per-user-height-and-device-time-zone.md), [ADR 0057](../decisions/0057-per-account-weight-and-length-units.md)
- **Check**: none
- **Revisit when**: a client that can't import TypeScript, such as a native app, has to apply the same rules.
- **Exceptions**:
  - `domain/reminder.ts`: copies the daily reminder's text, because importing the catalogs would bundle all of them into the service worker.

## Wire shapes live in contracts

- **Rule**: Every request and response body is a zod schema with its type in `contracts/<resource>.ts`. Routes answer with `satisfies <Response>`, and the web never redeclares a shape.
- **Scope**: `contracts/**`, `apps/api/src/features/**/routes.ts`, `apps/web/src/api/**`
- **Source**: [ADR 0059](../decisions/0059-web-source-layout-and-conventions.md)
- **Check**: none, partly `tests/api/response-contracts.test.ts`
- **Revisit when**: an outside client needs a published schema or a versioned API.
- **Exceptions**: none

## Request input is parsed by a schema where it enters

- **Rule**: Bodies and queries are parsed with `parseBody`, `parseQuery` or `parseInput`, which turn a failure into the API's own error code. A date in a path or query may instead be checked with `isDateOnly` and `createValidationError`, in the route or in the function it shares with MCP or the collector. Ids are lookup keys and need no schema. Code past that point trusts the value.
- **Scope**: `apps/api/src/features/**`, `apps/api/src/http/request-validation.ts`
- **Source**: [API guidance](../../apps/api/AGENTS.md)
- **Check**: none
- **Revisit when**: a schema can't report the error code a form needs, in a second feature besides goals.
- **Exceptions**:
  - `apps/api/src/features/goals/save-goal.ts`: `validateGoalInput` in the domain checks the raw body, so each broken rule answers with its own code.
  - `apps/api/src/features/csv/routes.ts`: reads a multipart upload, and reports errors per row and column.
  - `apps/api/src/features/account-file/parse-account-file.ts`: reports where in the file the first problem is, which `parseInput` hides.
  - `apps/api/src/features/oauth/consent.ts`: the OAuth library validates the authorization request, which arrives as the consent page's query.

## Routes handle HTTP and services hold behavior

- **Rule**: A `routes.ts` parses, guards, picks the status code and calls the feature's functions. A product rule sits in one of those functions, so the collector, MCP and the scheduled jobs can call it.
- **Scope**: `apps/api/src/features/**`
- **Source**: this register, a practice every feature follows
- **Check**: none
- **Revisit when**: more than half of the features have services that only forward to a repository.
- **Exceptions**: none

## API code is organised by feature

- **Rule**: `features/<name>/` holds a feature's `routes.ts` and its functions; `http/` holds what every request shares; `db/` holds persistence. A feature may import another's named function, never its routes, and two features never import each other. The MCP tools reuse the functions behind the HTTP routes. `http/` imports no feature, and `db/` nothing else from the API.
- **Scope**: `apps/api/src/**`
- **Source**: this register, a practice every feature follows
- **Check**: `.dependency-cruiser.mjs`
- **Revisit when**: two features need each other's functions.
- **Exceptions**:
  - `apps/api/src/http/require-session.ts`: imports `resolveSession` from the auth feature, which owns the session cookie.

## Queries live in repositories

- **Rule**: Only `apps/api/src/db/` imports Drizzle or holds SQL; the rest of the API calls its repositories.
- **Scope**: `apps/api/src/**`
- **Source**: [ADR 0060](../decisions/0060-drizzle-for-d1-queries-and-generated-migrations.md), [ADR 0017](../decisions/0017-plan-serverless-postgres-migration-v2.md)
- **Check**: `eslint.config.mjs`
- **Revisit when**: an ADR supersedes 0017, or the same join appears in two repositories.
- **Exceptions**: none

## The schema file is the only definition of the database

- **Rule**: `apps/api/src/db/schema.ts` defines the tables, row types derive from it and drizzle-kit generates the migrations.
- **Scope**: `apps/api/src/db/**`, `infra/migrations/**`
- **Source**: [ADR 0060](../decisions/0060-drizzle-for-d1-queries-and-generated-migrations.md)
- **Check**: `tests/api/schema.test.ts`
- **Revisit when**: Drizzle 1.0 is released, which drops the migration layout wrangler reads.
- **Exceptions**: none

## Requests use repositories bound to their user

- **Rule**: A handler reads repositories from `c.get("repositories")`, built for the authenticated user, and every query on user data filters by that user. Only code with no request user builds a repository itself. `users` and `pushSubscriptions` are not bound: a handler passes them the request's user id, and their `list…Candidates` methods, which read every account, are for the scheduled jobs.
- **Scope**: `apps/api/src/**`
- **Source**: [ADR 0044](../decisions/0044-multi-user-accounts-with-oauth-sign-in.md)
- **Check**: none, partly `eslint.config.mjs`, `tests/api/user-isolation.test.ts` and `infra/scripts/check-user-filters.mjs`
- **Revisit when**: an account can read another account's data, such as sharing or an admin role.
- **Exceptions**:
  - `apps/api/src/features/auth/oauth-flow.ts`: creates the user, so none is signed in yet.
  - `apps/api/src/features/auth/routes.ts`: the local sign-in, for the same reason.
  - `apps/api/src/features/auth/session.ts`: finds the user from the cookie.
  - `apps/api/src/http/require-api-token.ts`: finds the user from the bearer token, for the collector and `/mcp`.
  - `apps/api/src/features/oauth/authorization-server.ts`: the token endpoint, which has no request user, checks that the connection's account exists.
  - `apps/api/src/features/reminders/daily-reminder.ts`: a scheduled job, which reads across accounts.
  - `apps/api/src/features/reminders/water-reminder.ts`: a scheduled job, which reads across accounts.
  - `apps/api/src/features/reminders/weekly-summary.ts`: a scheduled job, which reads across accounts.
  - `apps/api/src/e2e.ts`: seeds a user for tests.

## Errors travel as codes

- **Rule**: The API throws an `AppError` subclass from `infra/errors.ts` with an `ErrorCode`; `handleAppError` alone builds the body. The web shows the catalog's text for the code through `formatApiErrorMessage`, never the server's `message`.
- **Scope**: `apps/api/src/**`, `apps/web/src/**`, `infra/errors.ts`, `contracts/http.ts`
- **Source**: [ADR 0056](../decisions/0056-english-base-language-with-pt-br-and-es-translations.md)
- **Check**: none, partly `eslint.config.mjs` and `apps/web/src/lib/error-text.ts`
- **Revisit when**: an outside client needs a standard error format.
- **Exceptions**:
  - `apps/api/src/features/oauth/routes.ts` and `apps/api/src/features/mcp/routes.ts`: protocol clients read these errors, so they are OAuth's own.

## The user's day comes from the user's time zone

- **Rule**: The API gets "today", the week and local times from `userToday`, `getCurrentDateOnly` and `resolveTimeZone`; the web from `getTodayIsoDate` in `lib/date-format.ts`. Date arithmetic uses `domain/date.ts`.
- **Scope**: `apps/api/src/**`, `apps/web/src/**`, `domain/**`
- **Source**: [ADR 0046](../decisions/0046-per-user-height-and-device-time-zone.md)
- **Check**: none
- **Revisit when**: a user can log for a zone other than the device's.
- **Exceptions**: none

## Values are stored and sent in kg, cm and ml

- **Rule**: The database, the API, CSV, the collector and MCP carry metric values. Only the web and the notifications convert, at input and display, with `domain/units.ts`.
- **Scope**: `apps/**/src/**`, `contracts/**`, `domain/units.ts`
- **Source**: [ADR 0057](../decisions/0057-per-account-weight-and-length-units.md)
- **Check**: none
- **Revisit when**: CSV import has to accept lb or in.
- **Exceptions**: none

## Derived values are computed, never stored

- **Rule**: BMI, fat and muscle in kg, weekly averages, variations and goal progress are computed from the stored records on each read. The server owns the averages of Home's weeks and of History, and the web marks them as waiting while a change is pending instead of recomputing them; Trends averages the raw points it reads. An average is taken over stored values and converted to the account's units after.
- **Scope**: `apps/api/src/**`, `apps/web/src/lib/**`, `domain/**`
- **Source**: [Architecture overview](overview.md), [ADR 0063](../decisions/0063-offline-first-logging-with-a-persisted-cache-and-an-outbox.md)
- **Check**: none
- **Revisit when**: an account passes 2,000 measurements, or a request fails on the Worker's CPU limit.
- **Exceptions**:
  - `apps/api/src/features/goals/save-goal.ts`: stores a goal's starting values, so a later edit of a record doesn't move its start.

## Every web route folder has the same layout

- **Rule**: A route root holds only `index.tsx`; the rest sits in `components/`, `hooks/` or `lib/`, any other subfolder is a nested route, and file names are unique across the web source.
- **Scope**: `apps/web/src/routes/**`
- **Source**: [ADR 0061](../decisions/0061-web-route-folder-layout.md)
- **Check**: `tests/infra/repo-conventions.test.ts`
- **Revisit when**: a route's `components/` passes 25 files with its section subfolders in use.
- **Exceptions**: none

## Web code lives with its only route, or in the shared layer

- **Rule**: Code one route uses lives in that route's folder; code two or more use lives in the shared `components/`, `hooks/` or `lib/`. Sibling routes never import each other, a nested route may import from its parent but not the reverse, and shared code imports no route. `api/`, the per-resource hooks and `components/ui/` are shared whatever their consumers.
- **Scope**: `apps/web/src/**`
- **Source**: [ADR 0059](../decisions/0059-web-source-layout-and-conventions.md), [ADR 0061](../decisions/0061-web-route-folder-layout.md)
- **Check**: `.dependency-cruiser.mjs` for the imports. For a shared file that only one route uses, partly `tests/infra/repo-conventions.test.ts`, which looks at `lib/`
- **Revisit when**: a shared folder passes 60 files.
- **Exceptions**:
  - `apps/web/src/components/shell/auth-gate.tsx`: shows the login or no-connection screen in place of the route the user can't open.

## Web lib folders hold logic without React

- **Rule**: A `lib/` file imports no React, no hook, no component and no `api/` module, so a unit test calls it directly.
- **Scope**: `apps/web/src/lib/**`, `apps/web/src/routes/**/lib/**`
- **Source**: [ADR 0061](../decisions/0061-web-route-folder-layout.md)
- **Check**: `eslint.config.mjs` for React and `api/`, `.dependency-cruiser.mjs` for hooks and components
- **Revisit when**: a third `lib/` file needs an `api/` module.
- **Exceptions**:
  - `apps/web/src/lib/push-device.ts`: deletes this device's subscription on the server as part of turning push off.

## Server data goes through per-resource hooks

- **Rule**: `api/<resource>.ts` holds the fetchers and `api/query-keys.ts` the keys. Only the hooks in `hooks/` call them; routes and components call the hooks. A write with a device queue updates and invalidates the cache in its `api/` store, for the direct and the queued path alike; hooks own every other cache update.
- **Scope**: `apps/web/src/**`
- **Source**: [ADR 0059](../decisions/0059-web-source-layout-and-conventions.md), [ADR 0037](../decisions/0037-use-tanstack-query-for-server-state.md), [ADR 0077](../decisions/0077-let-a-write-with-a-queue-own-its-cache-updates.md)
- **Check**: none, partly `eslint.config.mjs`
- **Revisit when**: a screen needs data with no React component mounted.
- **Exceptions**:
  - `apps/web/src/main.tsx`: wires the query client and loads the queues at start.
  - `apps/web/src/components/shell/crash-screen.tsx`: reports a render failure and drops the stored cache, when no hook can be trusted to run.

## Offline writes go through a device queue

- **Rule**: A write that must work offline goes through its store in `api/` (`measurement-writes.ts` over `outbox-store.ts`, `water-queue-store.ts`, `profile-queue-store.ts`), never a fetcher called from a hook. The queue and sync logic sit in `lib/`, and no such write leaves the device, directly or from the queue, before the server confirms the user.
- **Scope**: `apps/web/src/api/**`, `apps/web/src/hooks/**`, `apps/web/src/lib/**`
- **Source**: [ADR 0063](../decisions/0063-offline-first-logging-with-a-persisted-cache-and-an-outbox.md), [ADR 0064](../decisions/0064-water-intake-with-pace-reminders.md), [ADR 0076](../decisions/0076-hold-every-queueable-write-until-the-session-is-confirmed.md)
- **Check**: none, partly `tests/web/offline-queues.test.ts` and `tests/web/stored-queues.test.ts`, which sends the changes that earlier builds left on a device
- **Revisit when**: a fourth kind of write has to work offline.
- **Exceptions**: none

## API responses outlive a deploy

- **Rule**: A response field is removed or renamed only in a release after the one whose web build stopped reading it. A change to the shape of a persisted response raises `PERSIST_FORMAT_VERSION` in the same pull request.
- **Scope**: `contracts/**`, `apps/web/src/api/persist.ts`, `apps/web/src/api/query-keys.ts`
- **Source**: [ADR 0078](../decisions/0078-keep-api-responses-readable-by-the-previous-web-build.md)
- **Check**: none, partly `tests/web/persisted-shapes.test.ts`, which fails when a persisted shape changes under the same version. No check notices a field dropped too early for an open tab.
- **Revisit when**: a deploy breaks an open tab or a stored cache, or the web and the API stop deploying together.
- **Exceptions**: none

## User-visible text comes from the catalogs

- **Rule**: Text a user sees, notifications included, is a key in `domain/locales/` read through `t()` or `translate`. The web formats numbers and dates with `lib/number-format.ts` and `lib/date-format.ts`.
- **Scope**: `apps/web/src/**`, `apps/api/src/features/reminders/**`, `domain/locales/**`
- **Source**: [ADR 0056](../decisions/0056-english-base-language-with-pt-br-and-es-translations.md)
- **Check**: none, partly `eslint.config.mjs`, which covers JSX text and formatting but not a toast or a string built in a variable, and `infra/scripts/check-i18n.mjs`
- **Revisit when**: a fourth language is added, or a catalog passes 1,500 keys.
- **Exceptions**: none
