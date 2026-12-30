<p align="center">
  <img src="apps/web/icons/app-icon.svg" alt="Weekilo icon" width="96" height="96">
</p>

<h1 align="center">Weekilo</h1>

<p align="center"><strong>Your body's story, week by week.</strong></p>

<p align="center">A personal, mobile-first PWA for logging daily body metrics from a bioimpedance scale and tracking weekly progress through simple averages and comparisons.</p>

<p align="center">
  <a href="https://github.com/antonbsa/weekilo/actions/workflows/main-checks.yaml"><img src="https://img.shields.io/github/actions/workflow/status/antonbsa/weekilo/main-checks.yaml?branch=main&label=CI" alt="CI status"></a>
  <a href="https://github.com/antonbsa/weekilo/releases/latest"><img src="https://img.shields.io/github/v/release/antonbsa/weekilo" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/antonbsa/weekilo" alt="MIT license"></a>
</p>

Weekilo replaces a spreadsheet: log the morning's scale readings in a few taps on the phone, then see how this week compares with the last one without calculating anything. It is built for one person, on purpose, and is not a generic fitness platform.

| Home                                 | Entry                                  | History                                    | Trends                                   |
| ------------------------------------ | -------------------------------------- | ------------------------------------------ | ---------------------------------------- |
| ![Home screen](docs/images/home.png) | ![Entry screen](docs/images/entry.png) | ![History screen](docs/images/history.png) | ![Trends screen](docs/images/trends.png) |

On a computer or a tablet in landscape, Home shows each metric's week beside its chart:

![Home on a wide screen](docs/images/home-wide.png)

## Features

- One measurement per date: only weight is required. Body fat, muscle, resting metabolism, waist, sleep, mood and notes are optional, and energy, alcohol, joint pain and the off-protocol and sick flags can be turned on in Settings. Picking a date with a record opens it for editing.
- BMI, body fat kg and muscle kg derived from each reading.
- The partial current week compared with the previous full week (Monday to Sunday), with no health advice. Changes stay neutral in color unless an active goal targets the metric.
- A goal to lose, gain or maintain weight, with optional body fat, muscle and waist targets and today's pace on Home.
- Optional water tracking, with a daily target, your own containers and today's pace.
- Opt-in notifications per device: a daily reminder to log, a water reminder and a weekly goal summary.
- Offline use: the installed app opens with your last-known data, and the measurements and water you log sync the next time it is open and online.
- History by week and one trend chart at a time on a phone; on a wide screen, every metric's week beside its chart on Home, and History as one table.
- English, Portuguese and Spanish, kg and cm or lb and inches, light and dark themes.
- CSV import from the old spreadsheet, export of the measurements as CSV, and a JSON file with everything that you can import back.
- GitHub and Google sign-in with a private history per account, which you can delete yourself.

In use. Try it at [weekilo.antonbsa.dev](https://weekilo.antonbsa.dev).

## Engineering Highlights

- One Cloudflare Worker serves the API and the web app, so there is one origin, no CORS and a first-party session cookie.
- Sign-in is OAuth only, with sessions in D1 and every query bound to one account, because sign-up is open and the data is personal.
- Merges deploy to a preview environment and only a published release reaches production, with a daily encrypted off-site backup.
- The installed app works offline: a persisted cache opens it without a network and queued changes sync later, with conflicts left for the user to resolve.
- An AI agent can read an account's measurements, goals and daily water totals through an MCP server it connects to by signing in (the Worker is the OAuth authorization server) or with a personal token, and through collector routes. An app connected by signing in can also set, adjust and end the goal; everything else is read-only.

The [case study](docs/case-study.md) covers the problem, the constraints, the design and its trade-offs on one page.

## Quickstart

```sh
git clone https://github.com/antonbsa/weekilo.git
cd weekilo
nvm use
npm install
npm run db:setup
npm run dev
```

Open `http://localhost:5173` and tap **Sign in as dev** to sign in as the local seed user. The [run locally guide](docs/guides/run-locally.md) covers seeding, tests and the other scripts.

## Documentation

- [Case study](docs/case-study.md): the whole project on one page
- [Product](docs/product.md): what it is for, how it behaves, what it deliberately doesn't do and how it keeps running
- [Architecture](docs/architecture/overview.md): how it works end to end and why, with a page per subsystem
- [All documentation](docs/README.md): guides, operations, reference, decisions and history

## Contributing

Weekilo is maintained by [@antonbsa](https://github.com/antonbsa). Issues are welcome. Executable work is tracked as GitHub issues and described in [how the project is run](docs/architecture/project-process.md); conventions for coding agents live in [`AGENTS.md`](AGENTS.md).

## License

[MIT](LICENSE). The licenses of the icons copied from other sets are in [Third-party notices](THIRD_PARTY_NOTICES.md).
