import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, resolve } from "node:path"
import { withoutHeredocs } from "./hook-io.mjs"

function git(cwd, ...args) {
  try {
    return execFileSync("git", ["-C", cwd, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim()
  } catch {
    return null
  }
}

const gitPath = (cwd, flag) =>
  git(cwd, "rev-parse", "--path-format=absolute", flag)

/** The root of the checkout holding `path`, or null outside `projectDir`'s repository: notes and sibling projects are not governed by its rules, and every worktree shares one common git dir. */
function projectRoot(path, projectDir) {
  let dir = path
  while (!existsSync(dir)) dir = dirname(dir)
  const root = git(dir, "rev-parse", "--show-toplevel")
  return root &&
    gitPath(root, "--git-common-dir") ===
      gitPath(projectDir, "--git-common-dir")
    ? root
    : null
}

const isOnMain = (root) => git(root, "branch", "--show-current") === "main"

/** The checkout on `main` where writing `file` would change it, or null when the write is fine. */
export function mainCheckoutOf(file, projectDir) {
  // From the parent directory, so a file inside a worktree checks that worktree's branch.
  const root = projectRoot(dirname(file), projectDir)
  const ignored = root && git(root, "check-ignore", "-q", file) !== null
  return root && isOnMain(root) && !ignored ? root : null
}

/** Where `path` points from `dir`; the root, which no rule covers, when a variable hides it. */
const at = (dir, path) =>
  /[$`]/.test(path) ? "/" : resolve(dir, path.replace(/^~(?=\/|$)/, homedir()))

/** Shell statements in order, each with its words, redirect targets and directory. Heredoc bodies and quoted text are dropped, since a `>` there writes nothing. */
export function* statements(command, cwd) {
  const code = withoutHeredocs(command)
    .replace(/\\\n/g, " ")
    .replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, (quoted) =>
      /[\s<>|&;()]/.test(quoted) ? "''" : quoted.slice(1, -1),
    )
  const outer = []
  let dir = cwd
  for (const part of code.split(/(&&|\|\||[;|\n()])/)) {
    if (part === "(") outer.push(dir)
    if (part === ")") dir = outer.pop() ?? dir
    const redirects = [...part.matchAll(/>{1,2}\s*([^\s<>&]+)/g)].map(
      (match) => match[1],
    )
    const words = part
      .replace(/\d?>{1,2}\s*[^\s<>&]+/g, "")
      .split(/\s+/)
      .filter((word) => word && !/^(\w+=.*|sudo|env|do|then|else)$/.test(word))
    if (words[0] === "cd") dir = at(dir, words[1] ?? "~")
    yield { dir, redirects, words }
  }
}

/** The files a statement writes, moves or deletes by its own arguments. */
function writtenFiles([name, ...args], dir) {
  const operands = args.filter((arg) => !arg.startsWith("-"))
  const existing = operands.filter((arg) => existsSync(at(dir, arg)))
  switch (name) {
    case "sed":
    case "perl":
      return args.some((arg) => /^(-\w*i|--in-place)/.test(arg)) ? existing : []
    case "rm":
      return existing
    case "mv":
      return [...existing, ...operands.slice(-1)]
    case "cp":
    case "install":
      return operands.slice(-1)
    case "tee":
    case "touch":
    case "truncate":
      return operands
    default:
      return []
  }
}

/** The subcommand, arguments and directory of a git statement; null for any other program. */
export function gitCall({ dir, words }) {
  if (words[0] !== "git") return null
  let i = 1
  let cwd = dir
  for (; words[i]?.startsWith("-"); i++) {
    if (words[i] === "-C") cwd = at(cwd, words[i + 1] ?? ".")
    if (/^-[Cc]$/.test(words[i])) i++
  }
  return { args: words.slice(i + 1), cwd, subcommand: words[i] }
}

/** Whether `command` changes files or the branch of a checkout on `main`. It catches the usual ways, not every one: a script that writes files passes, and the pre-commit hook still refuses its commit. */
export function writesToMain(command, cwd, projectDir) {
  for (const statement of statements(command, cwd)) {
    const { dir, redirects, words } = statement
    const files = [...redirects, ...writtenFiles(words, dir)]
    if (files.some((file) => mainCheckoutOf(at(dir, file), projectDir)))
      return true

    const call = gitCall(statement)
    // A directory this same command creates, such as a new worktree, has no branch to check yet.
    const root =
      call && existsSync(call.cwd) && projectRoot(call.cwd, projectDir)
    if (!root) continue
    const { subcommand } = call
    const isMainCheckout =
      gitPath(root, "--git-dir") === gitPath(root, "--git-common-dir")
    if (
      (/^(commit|am|cherry-pick|revert)$/.test(subcommand) && isOnMain(root)) ||
      (/^(switch|checkout)$/.test(subcommand) && isMainCheckout)
    )
      return true
  }
  return false
}
