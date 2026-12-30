---
status: Accepted
area: product
amends: ["0054"]
---

# 0084 — Say Whether a Save Adjusts the Goal or Starts Another

## Status

Accepted

## Context

ADR 0054 had the API deduce, from the dates and targets, whether a save changed the active goal or closed it and opened another. It got two cases wrong: changing the target while moving the start later archived a goal the user was only correcting, and starting over with the same targets overwrote it. The form also opened on the active goal's start, so a new target saved there erased the goal it replaced, and most goals never reached the history.

## Decision

This replaces what ADR 0054 decided under "Versioning by validity periods", except ending a goal, which is unchanged.

- **The save says what it is.** `PUT /api/goal` takes `intent`: `adjust` or `new`. A save with no intent or an unknown one is refused with its own code and changes nothing. A tab of the previous build sends none during a deploy, and guessing could overwrite or end a goal, while a refusal loses nothing.
- **Adjusting overwrites the active goal**, even when the start moves later, and never adds one to the history. With no active goal it is refused.
- **An unchanged start keeps the stored start reference**, so changing a target doesn't move the start because a record was corrected since. A goal that started today is read again, since its day is still being recorded.
- **A new goal ends the active one the day before it starts**, even with identical targets, and takes its own start reference. It must start after the active goal's start. An active goal that started today is replaced by one starting today and leaves no entry, since it would end before it started.
- **Two forms.** `/goal` adjusts the active goal and `/goal/new` opens empty, starting today. Without an active goal both set the first one. Saving over an active goal asks for confirmation, since a past goal can't be reopened.
- **Each stored goal is one entry in the history**, with no grouping.

## Consequences

- A tab still on the previous build can't save a goal until it reloads.
- Starting over is something the user chooses, so a goal kept as a new one by mistake stays in the history.
- An adjustment no longer picks up later corrections of the records on the start date. Moving the start reads them again.
- Alternative not taken: taking a missing intent as `adjust`. The previous form relied on the API to open a new goal for a later start, so it would overwrite a goal its hint said would be kept.
