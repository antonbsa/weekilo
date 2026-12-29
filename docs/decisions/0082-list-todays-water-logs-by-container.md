---
status: Accepted
area: product
amends: ["0064"]
---

# 0082 — List Today's Water Logs by Container

## Status

Accepted

## Context

[ADR 0064](0064-water-intake-with-pace-reminders.md) gave Water no list of individual logs, because only the day's total mattered, and corrected mistakes with a negative log. In use, the total alone doesn't answer "did I already log that one?". The user logs a drink when it is finished, which is easy to forget, and a doubled or missing one moves the total, the pace and the reminders.

The amount and the time don't settle it either: the user keeps two 250 ml Containers, one for coffee and one for water, and a Water log stored only its amount.

## Decision

- **Today's logs are listed.** Tapping the water card, anywhere but its action buttons, opens a sheet with them, latest first: the Container, the time and the amount. It covers today only; past days keep only their total.
- **A log keeps its Container's name.** The name is copied when the log is made, like the amount, so renaming or deleting a Container never rewrites a log. The device sends it, so a log made offline keeps the name it was tapped with. It is null for any other amount and for logs made before this decision, which the list shows alike.
- **A mistake is corrected by deleting the log.** Each row has a delete button that asks first, and works offline through the Water queue like Undo. The form no longer removes water; it only adds an amount that is none of the Containers. A container drunk in part is deleted and added again as another amount.
- **The name only identifies the log.** A Container may be named after what it holds, but every drink counts the same: there is no drink type, hydration factor or total per drink, and ADR 0064's limit on tracking other intakes stands. The collector and the MCP server still return only daily totals.

## Consequences

- The API still accepts a negative log, since a device that was offline during the update can hold one, and keeps refusing what would take a date's total below 0. A removal made before the update shows in that day's list as a negative amount.
- Logs still can't be edited or made for another time or date.
- Alternatives not taken: listing only the time and the amount, which can't tell two Containers of the same size apart; storing the Container's id, whose name would change or vanish with it; and keeping the negative log beside the delete button, two ways to correct the same mistake.
