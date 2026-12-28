---
status: Accepted
area: web
amends: ["0074"]
amended-by: ["0081"]
---

# 0079 — Lay Out Entry in Two Columns on Wide Screens

## Status

Accepted

## Context

[ADR 0074](0074-give-wide-screens-their-own-layout.md) kept Entry as the phone's column, without the sidebar, on wide screens. On a computer that is a long scroll in the middle of an empty screen. A two-column page was prototyped with the app's own components and approved.

## Decision

This replaces what ADR 0074 decided for Entry. Goal stays in the phone's column, without the sidebar.

- **Entry keeps the sidebar from 1024px**, and takes up to 1120px beside it, as Home does. While today is open, the sidebar's button that logs or edits today is marked as the current screen instead of filled with the accent.
- **Two equal columns.** The left one has what the scale and the tape give, the context flags and the delete button: Scale, Calculated, Measurements, Context. The right one has what the user says: How you are and Notes. The reading and tab order go down one column, then the other.
- **One header row in place of the header and the footer**: the previous and next day arrows, the date as the screen's title, the mode badge, then Cancel and Save or Update.
- **The previous value of a scale sits at the end of its label's line**, so a form with every field on fits a 1440 × 900 window.

## Consequences

- Entry has two layouts to maintain and test.
- A section that joins Entry needs a column, and a longer form may no longer fit without scrolling.
- Crossing the width limit redraws the fields. The date and unsaved edits are kept, but an open calendar or joint picker closes and focus is lost.
- Alternatives not taken: a dialog, because the form is over 1200px tall in one column and would scroll inside it, and a side panel, which is narrow and which ADR 0074 had already rejected.
