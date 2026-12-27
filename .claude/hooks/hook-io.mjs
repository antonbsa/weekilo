import { readFileSync } from "node:fs"

/** Parses the PreToolUse payload Claude Code writes to stdin. */
export function readHookInput() {
  return JSON.parse(readFileSync(0, "utf8"))
}

/** Drops heredoc bodies, which are text rather than commands, unless a shell reads them. */
export function withoutHeredocs(command) {
  return command.replace(
    /<<-?\s*(['"]?)(\w+)\1(.*)\n[\s\S]*?\n\s*\2(?=\s|$)/g,
    (heredoc, _quote, _word, rest, offset) => {
      const line = command.slice(command.lastIndexOf("\n", offset) + 1, offset)
      return /\b(ba|da|z)?sh\b/.test(line + rest) ? heredoc : rest
    },
  )
}

/**
 * Prints a PreToolUse decision and exits. Staying silent (no call) leaves the normal permission flow in charge.
 * @param {"deny" | "ask"} decision
 */
export function decide(decision, reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: decision,
        permissionDecisionReason: reason,
      },
    }),
  )
  process.exit(0)
}
