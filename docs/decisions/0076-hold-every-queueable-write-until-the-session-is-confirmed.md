---
status: Accepted
area: web
amends: ["0063"]
---

# 0076 — Hold Every Queueable Write Until the Session Is Confirmed

## Status

Accepted

## Context

A user restored from the device may predate a sign-in as someone else, and requests carry the server's cookie. [ADR 0063](0063-offline-first-logging-with-a-persisted-cache-and-an-outbox.md) therefore keeps its queues from syncing until the session check of the current open names the user. It says nothing about a write made while online, which goes straight to the server: a measurement saved right after a cold open, before the check answers, would land in the account of whoever owns the cookie. The Water queue of [ADR 0064](0064-water-intake-with-pace-reminders.md) already holds its writes in that window; measurements and profile edits don't.

## Decision

- **A write that has a queue leaves the device, directly or from the queue, only after the server names the user.** Before that it is queued, and the confirmation sends it. This covers measurements, Water logs and profile edits.
- **Writes with no queue are not covered.** Goals, tokens and containers have nowhere to wait, and holding their button until the check answers would slow the common case for a rare one.

## Consequences

- A save made in the first moments of an open shows as pending until the check answers.
- Measurements and profile edits follow the rule once [#352](https://github.com/antonbsa/weekilo/issues/352) is done.
- Alternative not taken: sending the expected user id with each write, so the API could refuse a mismatch. It would cover every write, at the cost of a check on each route; it is the upgrade path if a write with no queue ever lands in the wrong account.
