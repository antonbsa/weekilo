---
status: Accepted
area: web
amends: ["0051", "0065"]
---

# 0086 — Size Dialogs for Wide Screens

## Status

Accepted

## Context

[ADR 0051](0051-adopt-tailwind-and-shadcn-ui-design-system.md) gave every dialog the phone's shape: 340px wide, or 420px for two of them, with full-width stacked actions. [ADR 0074](0074-give-wide-screens-their-own-layout.md) gave wide screens their own layout but left the dialogs as they were, so on a computer long content reads as a narrow column in an empty screen, and each button is as wide as the dialog.

## Decision

From 1024px of viewport width, the limit of ADR 0074:

- **Two widths.** A dialog for reading is 560px wide: "How to read this card", "How to connect", the CSV format, and the import preview with its lists. Every other centered dialog is 420px: confirmations, short forms, the joint picker and today's water logs.
- **Actions in one row on the right**, as wide as their labels, the safe action first and the main one last. An extra action such as Delete goes on the left. Tab follows that order, so Delete comes first there and last in the stack.
- **The title and the actions stay in view.** Past 5/6 of the screen's height, what is between them scrolls, in every dialog with a body rather than only in the long-read ones.

Below 1024px nothing changes. On a touch screen a form is still a form sheet at any width ([ADR 0065](0065-type-in-form-sheets-not-dialogs.md)); the row replaces the stacked actions only of the dialog a mouse gets.

## Consequences

- A label has to fit the row in the three languages, with room for its busy label. The tightest is the container form in Spanish, with three actions in 349 of the 370px.
- The component sets the width, so a screen doesn't choose one: `Dialog` is for reading, and confirmations, form dialogs and `Sheet` dialogs take 420px. The lists of the import preview are the one exception, a `Sheet` for reading.
