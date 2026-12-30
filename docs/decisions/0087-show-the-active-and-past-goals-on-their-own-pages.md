---
status: Accepted
area: product
amends: ["0030", "0054", "0081", "0084"]
---

# 0087 — Show the Active and Past Goals on Their Own Pages

## Status

Accepted

## Context

Past goals were stored and answered by `GET /api/goals`, but no screen listed them, so a user couldn't see what they had aimed for or how it ended. `/goal` was only a form, reached from Settings, so checking the active goal meant opening an edit screen.

## Decision

- **Four routes.** `/goal` shows the active goal and lists the previous ones, `/goal/edit` and `/goal/new` hold the form, and `/goal/:id` shows a past goal. This replaces the route [ADR 0084](0084-say-whether-a-save-adjusts-the-goal-or-starts-another.md) gave the form that adjusts. Home's goal card opens `/goal`, as the water card opens its list.
- **The result is the 7-day average on the goal's last day**, whatever its deadline: reached or the distance left for Lose and Gain, in or out of the range for Maintain, and "No data at the end" with no record in those 7 days. It is computed from the records and never stored, so correcting an old record changes it; the start reference stays as stored.
- **The app computes it** from the measurements and goals it already loads. The API gains no field.
- **A past goal is read-only, and can only be deleted.** It can't be edited or reopened. Deleting one is for good, asks for confirmation and leaves the measurements alone. The active goal is refused, since it has to be ended first, and only a session can delete: neither a personal token nor MCP.
- **No judgment.** The pages state facts, and a past result is always neutral in color, since [ADR 0054](0054-weight-goal-with-optional-secondary-targets.md) gives green and amber to the active goal only.
- **A goal's page has its weight chart at every width.** ADR 0030 kept charts in Trends and ADR 0081 gave Goal one only beside the form on wide screens. On these pages the chart is the content, with no field for it to push away; the phone's form still has none. On wide screens the pages reuse the form's 400px column, with the summary and the chart beside it.
- **Everything can be viewed from cached data**, and every change needs a connection.

## Consequences

- `/goal` loads every measurement on phones too, as Trends does.
- Nothing says how a goal stood on the day it ended if its records change later.
- Goal is reached from two places, so the page goes back to the one it was opened from, and to Settings when opened by its address.
- Alternatives not taken: storing the result when a goal ends, which old corrections would make wrong; and grouping versions of the same goal, since [ADR 0084](0084-say-whether-a-save-adjusts-the-goal-or-starts-another.md) already makes each entry a goal the user chose to start.
