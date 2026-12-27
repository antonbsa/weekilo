// PreToolUse guard for Bash: hard-enforces the repo rules prose alone cannot. They must hold in bypassPermissions mode too, where `ask` rules in settings.json never prompt.
import { matchesGlob } from "node:path"
import { fileURLToPath } from "node:url"
import { decide, readHookInput, withoutHeredocs } from "./hook-io.mjs"
import { gitCall, statements, writesToMain } from "./main-checkout.mjs"

const input = readHookInput()
const cwd = input.cwd ?? process.cwd()
const command = input.tool_input?.command ?? ""

/** Splits a shell command into simple commands. Naive about quoting, which only makes the checks stricter. */
function segments(cmd) {
  return cmd
    .split(/&&|\|\||[;|\n]/)
    .map((part) => part.trim().split(/\s+/).map(unquote).filter(Boolean))
    .filter((tokens) => tokens.length > 0)
}

function unquote(token) {
  return token.replace(/^(\$?\(|['"`])+|['"`)]+$/g, "")
}

/** Drops what may come before the program (`sudo`, `timeout 60`, `bash -c`, `VAR=value`), so tokens[0] is the program. */
function program(tokens) {
  const start = tokens.findIndex(
    (token, i) =>
      !/^(sudo|env|time|timeout|nohup|exec|command|xargs|do|then|else|\w+=.*|\d+[smh]?)$/.test(
        token,
      ) &&
      !(/^(ba|da|z)?sh$/.test(token) && /^-\w*c$/.test(tokens[i + 1])) &&
      !(i > 0 && /^-/.test(token)),
  )
  return start === -1 ? [] : tokens.slice(start)
}

// Release: publishing a GitHub release is the production deploy (ADR 0041), so agents only ever create drafts.
const RELEASE_DENY =
  'Publishing a GitHub release deploys production and stays a human action. Create it with `--draft`.'
if (
  /\bgh\s+release\s+create\b/.test(command) &&
  !/--draft\b(?!=false)/.test(command)
) {
  decide("deny", RELEASE_DENY)
}
if (
  /\bgh\s+release\s+edit\b/.test(command) &&
  /--draft(=|\s+)false\b/.test(command)
) {
  decide("deny", RELEASE_DENY)
}
if (
  /\bgh\s+api\b/.test(command) &&
  /releases/.test(command) &&
  /draft\W+false/.test(command)
) {
  decide("deny", RELEASE_DENY)
}

// Deployed Workers: production changes only through a published release (ADR 0041), and a deploy without `--env` creates a stray Worker.
const REMOTE_WORKER =
  /^(deploy|publish|rollback|delete|secret (put|delete|bulk)|versions (deploy|upload|secret)|triggers deploy|d1 delete)\b/

/** What a statement changes in Cloudflare: "production", "preview" or null. */
function deployedTarget(words) {
  const [bin = "", ...args] = program(words)
  if (!/(^|\/)(npm|npx|wrangler)$/.test(bin) || args.includes("--dry-run"))
    return null
  if (args.some((arg) => /^run(-script)?$/.test(arg))) {
    if (args.includes("deploy")) return "production"
    if (args.includes("deploy:preview")) return "preview"
  }
  const start = words.findIndex((word) => /(^|\/)wrangler(@.*)?$/.test(word))
  const flags = start === -1 ? [] : words.slice(start + 1)
  const action = flags.filter(
    (arg, i) =>
      !arg.startsWith("-") && !/^(-e|-c|--env|--config)$/.test(flags[i - 1]),
  )
  if (!REMOTE_WORKER.test(action.join(" "))) return null
  return /(^|\s)(--env|-e)[=\s]preview(\s|$)/.test(flags.join(" "))
    ? "preview"
    : "production"
}

const inner = [
  ...withoutHeredocs(command).matchAll(
    /\b(?:ba|da|z)?sh\s+-\w*c\s+(['"])([\s\S]*?)\1/g,
  ),
].map((match) => match[2])
const targets = [command, ...inner].flatMap((code) =>
  [...statements(code, cwd)].map(({ words }) => deployedTarget(words)),
)
if (targets.includes("production")) {
  decide(
    "deny",
    "Production changes only through a published release. Ask the user to run this command themselves if it is really needed.",
  )
}
if (targets.includes("preview")) {
  decide(
    "ask",
    "This changes the deployed preview, which a merge to main already updates. Confirm before running.",
  )
}

// Root .env.local / .env.production hold real values that exist nowhere else. Only the command text is checked.
const isSecretEnv = (token) =>
  token.includes(".env") &&
  [".env.local", ".env.production"].some((name) =>
    matchesGlob(name, token.split(/[/=]/).pop()),
  )
// An inline Python or Node script that opens one for writing, or deletes it.
const SCRIPT_WRITE =
  /(\bopen\(\s*['"][^'"]*\.env\.(local|production)['"]\s*,\s*(mode=)?['"]\w*[wax+]|(write|append|rm|unlink|rename|truncate|remove|copy)\w*\(\s*['"][^'"]*\.env\.(local|production)['"]|\bPath\([^)]*\.env\.(local|production)['"]\)\.(write|unlink|rename|replace))/
const ENV_DENY =
  'Writing, moving or deleting .env.local/.env.production is blocked: they hold real values that exist nowhere else. Stop and ask the user to make this change.'

const shell = withoutHeredocs(command)
if (
  />\|?\s*['"]?[^\s'"]*\.env\.(local|production)(?=$|[\s'";|&)])/.test(shell) ||
  SCRIPT_WRITE.test(command)
)
  decide("deny", ENV_DENY)
for (const raw of segments(shell)) {
  const [bin, ...args] = program(raw)
  const name = bin?.split("/").pop()
  const operands = args.filter((arg) => !arg.startsWith("-"))
  const writes =
    (["tee", "rm", "unlink", "truncate", "shred", "mv"].includes(name) &&
      args.some(isSecretEnv)) ||
    (["sed", "perl"].includes(name) &&
      args.some((arg) => /^(-\w*i|--in-place)/.test(arg)) &&
      args.some(isSecretEnv)) ||
    (["cp", "install", "ln", "rsync"].includes(name) &&
      isSecretEnv(operands.at(-1) ?? "")) ||
    (name === "find" &&
      args.some((arg) => /^(-delete|rm|unlink|shred|mv)$/.test(arg)) &&
      args.some(isSecretEnv)) ||
    // The names come through the pipe, so they are looked up in the whole command.
    (raw[0] === "xargs" &&
      /^(rm|unlink|shred|mv)$/.test(name) &&
      segments(shell).flat().some(isSecretEnv)) ||
    (name === "dd" &&
      args.some((arg) => arg.startsWith("of=") && isSecretEnv(arg)))
  if (writes) decide("deny", ENV_DENY)
}

// Worktree paths stay fixed for life: Orca tracks each worktree and its chat session by path.
const WORKTREE_DENY =
  'Keep the worktree at its path: Orca tracks worktrees (and their chat sessions) by path, so moving one breaks the session. Renaming the branch with `git branch -m` is fine. Ask the user if a move is really needed.'
for (const raw of segments(command)) {
  const [bin, ...args] = program(raw)
  const name = bin?.split("/").pop()
  // Skips `-C <dir>`/`-c <key=value>` so `git -C <dir> worktree move` matches too.
  const sub = args.filter(
    (arg, i) => !arg.startsWith("-") && !["-C", "-c"].includes(args[i - 1]),
  )
  const movesWorktree =
    (name === "git" && sub[0] === "worktree" && sub[1] === "move") ||
    (name === "mv" &&
      args.some((arg) => /\.agents\/worktrees\/[^/\s]/.test(arg)))
  if (movesWorktree) decide("deny", WORKTREE_DENY)
}

// Git: what settings.json denies by prefix, however it is spelled (`git -C <dir> push -f`, `git push origin +main`).
for (const statement of statements(command, cwd)) {
  const { args = [], subcommand } = gitCall(statement) ?? {}
  if (
    subcommand === "push" &&
    args.some((arg) => /^(\+|--force|--mirror$|-[a-z]*f)/.test(arg))
  ) {
    decide(
      "deny",
      "Force-pushing is blocked. Push a new commit, or ask the user to run this command themselves.",
    )
  }
  if (subcommand === "clean") {
    decide(
      "deny",
      "`git clean` can delete the real .env files. Remove the files you created by name.",
    )
  }
}

const projectDir = fileURLToPath(new URL("../..", import.meta.url))
if (writesToMain(command, cwd, projectDir)) {
  decide(
    "deny",
    "This changes a checkout on `main`, or switches the main checkout's branch under the user's editor. Create a worktree first (`git worktree add -b <branch-name> .agents/worktrees/<branch-name> origin/main`) and work there.",
  )
}

// Local D1: anything beyond a single read needs the user's yes every time.
// `npm run db:query -- "<sql>"` wraps `d1 execute`, so it is checked the same way.
// Each invocation is checked on its own, so a write chained after a SELECT still asks.
const D1_EXECUTE = /\bd1\s+execute\b|\bdb:query\b/g
const starts = [...command.matchAll(D1_EXECUTE)].map((match) => match.index)
const invocations = starts.map((start, i) =>
  command.slice(start, starts[i + 1]),
)
const isSingleSelect = (invocation) => {
  const sql = invocation.match(
    /(?:--command(?:=|\s+)|db:query\s+--\s+)(?:"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+))/,
  )
  const query = (sql?.[1] ?? sql?.[2] ?? sql?.[3] ?? "").trim()
  return /^select\b/i.test(query) && !/;\s*\S/.test(query)
}
if (!invocations.every(isSingleSelect)) {
  decide(
    "ask",
    "This d1 execute may mutate data or schema (not a single SELECT). Confirm what it changes and which database it targets.",
  )
}
if (
  segments(command).some((raw) => {
    const [bin, ...args] = program(raw)
    return (
      bin?.split("/").pop() === "rm" &&
      args.some((arg) => /(^|\/)\.wrangler(\/|$)/.test(arg))
    )
  })
) {
  decide(
    "ask",
    "Deleting .wrangler state wipes the local D1 (every local measurement). Confirm before running.",
  )
}
