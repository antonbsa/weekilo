---
status: Accepted
area: platform
---

# 0080 — Report Where the App Breaks, Without Data

## Status

Accepted

## Context

Production could fail without anyone knowing. The Worker logged its errors, but nobody was told to look. An error in the web app left no trace outside the phone it happened on, and a sync that failed in the background was swallowed on purpose. A cron trigger that stops firing writes nothing at all, so the reminders would just stop.

What the app holds is health data, and an error can carry it: a parser quotes the text it failed on, and a failed query lists its values.

## Decision

- **The web app reports where it broke, not what broke it.** `POST /api/client-errors` takes the error's class, the screen's address without its query and up to five positions in the built files. The message stays on the device. The contract admits only those shapes, so nothing else can reach a log.
- **Three moments report**: a screen that fails to render, an error no code handled and a failed read or send of the offline queues. A lost connection, a cancelled request and an answer from the API are expected and never reported. Each place reports once per open, at most five.
- **The report needs a session and the log leaves the account out.** Strangers can't fill the log, and nobody can tell from it whose app broke.
- **Alerts come from Cloudflare's Workers Issues**, which groups the Worker's exceptions, 5xx answers and `console.error` calls, client reports included. It is configured in `wrangler.toml`, and who gets told is set in the dashboard.
- **The cron is watched from outside.** After a minute in which every job ran, the Worker calls the address in the optional `CRON_HEARTBEAT_URL` secret. The monitor there alerts when the calls stop.

## Consequences

- A report says which line failed and not why, so some errors need a guess at the data to reproduce.
- An error on the sign-in screen or offline is lost.
- Positions refer to the minified build. They are read by building the same commit with source maps, which yields the same file names; the maps aren't published ([Watch production](../operations/watch-production.md)).
- Workers Issues is in open beta, so it may change or gain a price.
- Alternative not taken: an error service such as Sentry. It collects messages and page state by default, adds a processor of health data to the privacy policy and a library to the bundle, for an app with one user.
