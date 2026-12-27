# Seed And Reset Local Data

Use this page to change the data in your local database: reseed it, take it back to the defaults, or query it. It never touches deployed data. The seed's shape and flags are in [`infra/scripts/local-db/README.md`](../../infra/scripts/local-db/README.md).

## Prerequisites

- The app runs locally ([Run locally](run-locally.md)), so the local D1 exists.

## Steps

1. Add or update the default mocked data. It belongs to the dev user that **Sign in as dev** uses, which the seed creates when missing, with everything usable from the start: every optional field, Water with logs, and a goal. What you already changed in Settings, and goals or water you already have, stay. Energy and sick are on but never recorded, to show the empty states.

   ```sh
   npm run db:seed
   ```

2. Or go back to the full default, for example after testing something specific. **Destructive:** `db:reset` first deletes every local measurement and the dev user's goals, water logs, containers and choices in Settings. You stay signed in, and API tokens are kept. It is local-only.

   ```sh
   npm run db:reset
   ```

3. For deterministic checks, pass a date. Without it the seed generates dates relative to today, so the weekly views stay useful over time.

   ```sh
   npm run db:seed -- --today 2026-06-11
   npm run db:reset -- --today 2026-06-11
   ```

4. The default history covers at least 90 days. To change it, add `--weeks N`: it seeds N full weeks before the current one (default 13).

   ```sh
   npm run db:seed -- --weeks 26
   ```

5. Query the local database.

   ```sh
   npm run db:query -- "SELECT COUNT(*) AS count FROM measurements"
   ```

## Check

The query returns the row count you expect, History shows the seeded weeks, and Home shows the goal and Water. After a reset with `--today <date>`, the latest week ends on that date.

## When It Fails

| Symptom                                   | Cause                                                                    | Fix                                                                 |
| ----------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| The query errors with `no such table`     | The migrations were never applied to this local D1                       | Run `npm run db:setup`.                                             |
| The seed adds nothing                     | `db:setup` seeds only an empty table                                     | Use `npm run db:seed`, or `npm run db:reset` to start over.         |
| The dev user has no goal, or Water is off | The database was seeded before the seed filled them, or you changed them | Run `npm run db:reset`.                                             |
| The query shows no rows in a new worktree | Each worktree has its own local D1                                       | Run `npm run db:setup` there first ([Run locally](run-locally.md)). |
