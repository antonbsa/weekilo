---
status: Accepted
area: platform
amends: ["0048"]
---

# 0086 — Let Connected Apps Change the Goal

## Status

Accepted

## Context

A user who plans a goal with an agent has to copy it into Weekilo by hand, because the MCP server only reads ([0048](0048-read-only-mcp-server-authorized-by-personal-tokens.md)), which left a tool that writes as a separate decision. An app connected by signing in was already allowed, on the consent page, to change the user's data ([0085](0085-connect-mcp-clients-by-signing-in.md)). The goal and its rules are those of [0054](0054-weight-goal-with-optional-secondary-targets.md) and [0084](0084-say-whether-a-save-adjusts-the-goal-or-starts-another.md).

## Decision

- **Two tools, for the goal only.** `save_goal` adjusts the active goal or starts a new one, and `end_goal` ends it. Measurements, water and past goals stay read-only, and no tool reaches tokens, connections, sign-in or the account.
- **Only connected apps get them.** A personal token neither lists nor can call them: it was created as read-only, may sit in a script, and nobody consented to more.
- **The agent says what it means.** `save_goal` requires the same `intent` as the app, `adjust` or `new`, and its description tells the agent to ask the user when that isn't clear. A save without it is refused.
- **The app's rules decide.** The tools call the functions behind `PUT` and `DELETE /api/goal`, so a refusal has the app's reason, as a tool error the agent can read. An adjustment sends only the values to change, `null` clears one, and the result is checked as a whole. A new goal starts today: an agent can't set or move a start date.
- **Every answer has the goal as it was before**, so the agent can help the user put its values back.
- **The client asks for confirmation.** Both tools are declared as destructive writes, so a client can ask before running them. Weekilo adds no approval step.
- **The consent stays general.** It says the app can read and change the user's data, then that for now it can change only the goal.

## Consequences

- A goal an agent changed looks like one changed in the app, with no mark of who did it.
- A client set to run tools without asking changes the goal without asking. If that proves a problem, approving changes in Weekilo is the next option.
- Weekilo still never suggests a target, a deadline or a rate. An agent's proposal is the agent's.
- An app connected before these tools existed gets them without a new consent, since what it was allowed covers them.
- Undo is not exact: an adjustment can be put back with the previous values, but an ended goal can't be reopened.
- Alternatives not taken: tokens that write (a leaked token would do more than read, and existing ones would have to change); an OAuth scope for writing (another choice for the user, with a single kind of write); one tool per intent (the choice between them would be the same guess, made by name).
