# Run The Checks

Use this page before opening a pull request. CI runs every tier on a pull request into `main` once it is ready for review, so locally run what your change can break. Each directory under `tests/` is a tier; CI's workflows are described in [Delivery](../architecture/delivery.md).

## Prerequisites

- Dependencies installed ([Run locally](run-locally.md)).

## Steps

1. Typecheck, lint and run the unit tier (`tests/{api,web,infra}`).

   ```sh
   npm run typecheck
   npm run lint
   npm run test:unit
   ```

   When you touched `apps/api/src/db/repositories` or the user-isolation tests, also check that a test covers every user filter. It removes one filter at a time, in memory, and takes about 20 seconds.

   ```sh
   npm run check-user-filters
   ```

   When you touched an offline queue, its sync or the goal rules, also check that the tests notice a wrong line there. It breaks one line at a time in a copy of the code, and takes a few minutes, so name the file you changed.

   ```sh
   npm run test:mutation -- --mutate apps/web/src/lib/outbox-sync.ts
   ```

2. Run the browser flows of the screens you changed (`tests/e2e`, against a mocked API), by path.

   ```sh
   npm run test:e2e -- tests/e2e/water.spec.ts
   ```

   Run the whole tier, with `npm run test:e2e`, when:
   - the change reaches every screen: shared components, the app shell, design tokens or the Playwright config;
   - CI won't run on the pull request yet: a draft, or one stacked on another branch.

   In that last case, or when the change touches the API or how the web app calls it, also run the flows against the real API (`tests/e2e-api`).

   ```sh
   npm run test:e2e:api
   ```

3. Check the documentation links and, when you touched the web app, that it builds into `apps/web/dist`, which is what production serves.

   ```sh
   npm run check-docs
   npm run build
   ```

While iterating, run a single file or test name instead of a whole tier. Local runs record no Playwright trace; add `-- --trace on` to get one.

The mocked browser flows are split by layout ([ADR 0074](../decisions/0074-give-wide-screens-their-own-layout.md)), one Playwright project each:

| Project  | Specs                        | Width  |
| -------- | ---------------------------- | ------ |
| `narrow` | `tests/e2e`, outside `wide/` | 1023px |
| `wide`   | `tests/e2e/wide`             | 1024px |

A test of what only wide screens show, or of crossing the limit, goes in `wide/`; everything else runs in the narrow layout. To run one layout, use `npm run test:e2e -- --project=wide`.

## Check

Every command exits 0.

## When It Fails

| Symptom                                                                     | Cause                                                                                           | Fix                                                                                                                                                           |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EBADENGINE` on any `npm` command                                           | Wrong Node version                                                                              | `nvm use`.                                                                                                                                                    |
| Vitest or Playwright stops with `node_modules is behind package-lock.json`  | The lockfile changed since the last install, as after a merge or a rebase                       | `nvm use`, then `npm ci`.                                                                                                                                     |
| Vitest fails with `Timeout calling "onTaskUpdate"` though every test passed | Probably an overloaded machine                                                                  | Run it again with fewer workers: `npm run test:unit -- --maxWorkers=4`.                                                                                       |
| `check-user-filters` reports `no isolation test fails without this filter`  | A repository filters by user and no test notices its absence                                    | Add a case to `tests/api/user-isolation.test.ts`.                                                                                                             |
| `test:mutation` ends with `Final mutation score … under breaking threshold` | More lines of the queues or the goal rules can break with no test failing                       | Open `reports/mutation/mutation.html`, find the `Survived` changes in the lines you touched, and add the test that tells them apart.                          |
| `persisted-shapes.test.ts` fails                                            | The shape of a response kept on the device changed, or a persisted query has no shape described | Raise `PERSIST_FORMAT_VERSION`, delete the old file in `tests/web/persisted-shapes/` and run the test to write the new one; describe a new query in the test. |
| An E2E test fails with `A mock answers what the API never would`            | The mocked body breaks the route's contract                                                     | Fix the mock with the builders in `tests/e2e/fixtures.ts`; a test about broken data sets `hasBrokenMocks`.                                                    |
| An E2E run stops because its port is already used                           | Another run in this checkout, or by chance another program, holds the port                      | Wait for that run: both build into the same folder. For another program, set `E2E_PORT=<port>`, or `E2E_API_PORT=<port>` for the real API.                    |
| `npm run lint` ends with a rule from `.dependency-cruiser.mjs`              | An import crosses a module boundary, closes a cycle, or left a file that nothing uses           | Do what the rule's `comment` says ([Architecture patterns](../architecture/patterns.md)). `npm run check-imports` runs only this part.                        |
| Lint refuses `waitForTimeout`                                               | A fixed wait passes locally and fails on a slower runner                                        | Wait for what the test needs with `expect` or `expect.poll`; when time itself must pass, use a named wait from `tests/e2e/waits.ts`.                          |
| A pull request is green with an error annotation on an E2E test             | The test is flaky: it failed and passed on its retry                                            | Open its trace in the run's `playwright-report` artifact, kept for 14 days, and fix the race.                                                                 |
| An E2E run stops with `is also in this checkout's path`                     | Playwright matches a filter against the absolute path, so that word would run every spec        | Filter by path, such as `tests/e2e/water.spec.ts`.                                                                                                            |
| `npm run check-docs` reports a broken link                                  | A page moved or a heading changed                                                               | Fix the link it names, or run `npm run docs:index` for the ADR index.                                                                                         |
