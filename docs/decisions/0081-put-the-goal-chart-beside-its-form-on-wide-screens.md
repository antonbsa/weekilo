---
status: Accepted
area: web
amends: ["0030", "0074", "0079"]
amended-by: ["0087"]
---

# 0081 — Put the Goal Chart Beside Its Form on Wide Screens

## Status

Accepted

## Context

[ADR 0079](0079-lay-out-entry-in-two-columns-on-wide-screens.md) gave Entry a wide layout and left Goal in the phone's column, without the sidebar. Goal has fewer and shorter fields than Entry, so the same two equal columns of cards leave each row mostly empty.

What the form doesn't answer on its own is whether a target and a date are realistic. That takes the weight so far next to the path being drawn. Several layouts were prototyped with the app's own components, and this one was approved.

## Decision

This replaces what ADR 0074 and ADR 0079 decided for Goal, and lets a chart out of Trends and Home, which ADR 0030 and ADR 0074 had limited it to.

- **Goal keeps the sidebar from 1024px**, with Settings marked as the current screen, and has the one header row of Entry in place of the header and the footer.
- **A 400px form and a chart beside it.** The column is as wide as its fields need, in the phone's order. The chart takes the rest and stays in view while the form scrolls.
- **The chart draws the goal being edited**, not the saved one: the weights and weekly averages as Trends draws them, then the way to the target at the deadline, or Maintain's range. It shows no goal line until the target makes sense, and follows the form once it rests for 350ms, since a pace of 0.50 passes through 0.05 while it is typed.
- **The current weight is today's 7-day average**, the value a goal is measured by, with the status Home shows. A goal that starts today has no status yet, except Maintain, whose range can be left at any time.
- **The phone keeps its summary card.** A chart above the fields would push them out of view.

## Consequences

- Goal has two summaries to maintain and test, and loads every measurement on wide screens, as Home does.
- The form is one tree at both widths, so crossing the limit keeps the fields and the focus.
- The chart covers weight only. The secondary targets have no preview.
- Alternatives not taken: two equal columns as in Entry, a summary band across the top, and a progress track in place of the chart, vertical or horizontal, which left most of its card empty.
