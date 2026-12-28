---
status: Accepted
area: platform
---

# 0078 — Keep API Responses Readable by the Previous Web Build

## Status

Accepted

## Context

The web app and the API deploy together, but a response outlives the deploy in two places. A tab left open keeps running the old build against the new API until it reloads, and the device keeps old responses in the persisted cache, which the new build reads first ([ADR 0063](0063-offline-first-logging-with-a-persisted-cache-and-an-outbox.md)). Neither case shows up in tests, where both sides are always the same version.

Recent changes met both. Counting event metrics in days ([ADR 0073](0073-count-event-metrics-in-days.md)) left the alcohol and joint averages in the dashboard response, because an open tab crashes without them, and raised the persisted cache's version so that old data without the new counts is dropped. Only the commits said why.

## Decision

- **A response field is removed or renamed only in a release after the one whose web build stopped reading it.** Until then the API keeps sending it.
- **A change to the shape of a persisted response raises `PERSIST_FORMAT_VERSION` in the same pull request.** An added field counts when the new build expects it to be there.

## Consequences

- Dropping a field takes two releases, and the first leaves an unused field in the contract.
- Raising the version empties the stored cache, so the first open after that deploy needs the network. Pending changes are safe: the queues are stored apart from the cache.
- `tests/web/persisted-shapes.test.ts` fails when a persisted shape changes under the same version. A field dropped too early for an open tab is left to review, with the [pattern register](../architecture/patterns.md).
- Alternative not taken: a versioned API. The web is the client these responses serve, and one release of overlap is enough for it.
