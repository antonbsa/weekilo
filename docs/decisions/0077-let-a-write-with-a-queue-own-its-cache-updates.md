---
status: Accepted
area: web
amends: ["0059"]
---

# 0077 — Let a Write with a Queue Own Its Cache Updates

## Status

Accepted

## Context

[ADR 0059](0059-web-source-layout-and-conventions.md) gives cache updates and invalidation to the per-resource hooks. [ADR 0063](0063-offline-first-logging-with-a-persisted-cache-and-an-outbox.md) then added writes that may reach the server later, from a sync no component started, so the stores in `api/` have to update the cache themselves. With both rules in force, what a write refreshes is stated twice, once in the hook for the direct path and once in the store for the queued one. The profile already does this for the height and the Water settings, and forgetting one side leaves a screen stale only online, or only after a sync.

## Decision

- **A write with a queue updates and invalidates the cache in its store in `api/`,** for the direct and the queued path alike. The hook that calls it adds only what belongs to the screen, such as a toast.
- **Hooks keep every other cache update,** and stay the only callers of `api/`: routes and components, `components/shell/` included, go through a hook.

## Consequences

- What a queued write refreshes has one place to change.
- The stores take the `QueryClient` as an argument, as they already do, so unit tests can check the refresh without a component.
- The profile follows the rule once [#355](https://github.com/antonbsa/weekilo/issues/355) is done.
- Alternative not taken: a hook that listens to the queues and refreshes after a sync. The direct path would still need its own list.
