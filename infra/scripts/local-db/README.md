# Local DB Tooling

Development-only tooling for preparing and seeding the local Cloudflare D1 database.

These commands never target remote or production D1. They only use Wrangler's local D1 mode.

## Commands

Prepare local D1 for development:

```sh
npm run db:setup
```

This applies local migrations and seeds only when the local `measurements` table is empty. On a database seeded before an option existed, run `npm run db:reset` to turn it on.

Seed or update the default data, keeping the dev user's goals, water logs, containers and Settings:

```sh
npm run db:seed
```

Go back to the full default after testing something specific:

```sh
npm run db:reset
```

This deletes every local measurement and the dev user's goals, water logs, containers and choices in Settings, then seeds again. The account, its language, its sessions and its API tokens stay.

For deterministic data, pass an explicit date:

```sh
npm run db:seed -- --today 2026-06-11
```

For a shorter or longer history, `--weeks N` seeds N full weeks before the current one. The default is 13, which always covers at least 90 days; `--weeks 26` covers about six months:

```sh
npm run db:seed -- --weeks 26
```

## Seed Data

The seed attaches every measurement to the dev user that `POST /api/auth/dev-login` (**Entrar como dev**) signs in as, found by its `dev`/`dev` identity and created when missing. It creates:

- the previous full Monday-to-Sunday weeks (13 by default, `--weeks N` to change it, drifting further from the current values the older they are);
- the current partial week through the selected `today` date;
- one current-week record with missing optional values.

The seeded records carry weight, body fat, muscle, resting metabolism, waist, sleep, disposition and alcohol, with joint pain, off-protocol weigh-ins and notes on some days; the missing-values record lacks body fat, metabolism, waist, sleep, disposition and alcohol. Energy and sick are turned on but never recorded, so the empty states of a line and of an event metric always show.

It also makes everything in the app usable for the dev user, so testing something specific means changing a default instead of turning it on:

- a height of 180 cm and all the measurement fields;
- Water with the suggested target, the default stop time and three containers (250, 500 and 1,000 ml);
- water logs of 1,500 to 3,000 ml on each past day, and 500 ml at 8:00 and at 10:30 today when those times have passed;
- an active goal to reach 70 kg, from 8 weeks ago to 4 weeks ahead, with body fat, muscle and waist targets that show the on pace, ahead and behind statuses at once;
- an ended goal before it, so the charts show a change of goal.

Each applies only where the account has none or never chose, and a day that already has a water log keeps its total, so reseeding keeps what you changed. Reminders stay off, because they are turned on per device, and no API token is seeded, because the app shows a token only when creating it.

Dates are generated in TypeScript because weekly grouping and current-week comparison depend on the current date. The SQL shape stays readable in `seed-template.sql` and `reset-template.sql`.
