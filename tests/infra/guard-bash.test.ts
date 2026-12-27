import { execFileSync, spawnSync } from "node:child_process"
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

// @ts-expect-error The hooks are plain JavaScript.
import * as mainCheckout from "../../.claude/hooks/main-checkout.mjs"

const { mainCheckoutOf, writesToMain } = mainCheckout

const hook = fileURLToPath(
  new URL("../../.claude/hooks/guard-bash.mjs", import.meta.url),
)

/** Runs the Bash guard on `command` and returns its decision, or undefined when it stays silent. */
function decision(command: string): string | undefined {
  const result = spawnSync("node", [hook], {
    input: JSON.stringify({ cwd: tmpdir(), tool_input: { command } }),
    encoding: "utf8",
  })
  // A crashed hook lets the command through, which would read here as "allowed".
  expect(result.stderr).toBe("")
  if (!result.stdout) return undefined
  return JSON.parse(result.stdout).hookSpecificOutput.permissionDecision
}

describe("guard-bash local D1 queries", () => {
  it("lets a single SELECT through npm run db:query", () => {
    expect(
      decision('npm run db:query -- "SELECT COUNT(*) FROM measurements"'),
    ).toBeUndefined()
  })

  it("asks before a write through npm run db:query", () => {
    expect(decision('npm run db:query -- "DELETE FROM measurements"')).toBe(
      "ask",
    )
  })

  it("asks before a write chained after a SELECT", () => {
    expect(
      decision(
        'npm run db:query -- "SELECT 1" && npx wrangler d1 execute DB --local --command "DROP TABLE users"',
      ),
    ).toBe("ask")
  })
})

describe("guard-bash deployed Workers", () => {
  it.each([
    "npm run deploy",
    "npm run build && npm run deploy",
    "npm --workspace @weekilo/api run deploy",
    "npm run -w @weekilo/api deploy",
    "(cd apps/api && npx wrangler deploy --env production)",
    "cd apps/api; CLOUDFLARE_ACCOUNT_ID=x npx --yes wrangler@4 deploy -e production",
    "npm exec -- wrangler deploy --env=production",
    "./node_modules/.bin/wrangler deploy",
    'bash -c "npx wrangler deploy --env production"',
    "timeout 60 npx wrangler rollback --env production",
    "echo value | npx wrangler secret put GITHUB_CLIENT_ID --env production",
    "npx wrangler --env production secret delete X",
    "npx wrangler versions deploy --env production",
    "npx wrangler d1 delete weekilo-prod",
    "npx wrangler delete --env production",
  ])("denies %s", (command) => {
    expect(decision(command)).toBe("deny")
  })

  it.each([
    "npm run deploy:preview",
    "npx wrangler deploy --env preview",
    "./node_modules/.bin/wrangler deploy --env preview",
    "npx wrangler secret put X --env preview",
  ])("asks before %s", (command) => {
    expect(decision(command)).toBe("ask")
  })

  it.each([
    "npx wrangler deploy --dry-run --env production",
    "npx wrangler secret list --env production",
    "npm run check-secrets:production",
    "npm run build",
    'git grep -n "wrangler deploy" docs',
    'git grep -n "secret put\\|npm run deploy\\|wrangler deploy" docs',
    "cat > /tmp/notes.md <<'E'\nnpm run deploy\nE",
    "git log --grep deploy",
  ])("allows %s", (command) => {
    expect(decision(command)).toBeUndefined()
  })
})

describe("guard-bash real environment files", () => {
  it.each([
    "rm .env.local",
    "rm -rf .env*",
    "rm -f apps/../.env.l*",
    "mv .env.{local,production} /tmp",
    "find . -name '.env*' -delete",
    'find . -name ".env.local" -exec rm {} +',
    "ls .env.* | xargs rm",
    "echo A=1 > .env.local",
    "cp .env.development .env.local",
    `python3 -c "open('.env.local', 'w').write('')"`,
    `python3 -c "from pathlib import Path; Path('.env.local').unlink()"`,
    `node -e "fs.writeFileSync('.env.production', '')"`,
  ])("denies %s", (command) => {
    expect(decision(command)).toBe("deny")
  })

  it.each([
    "cat .env.local",
    "ls -la .env*",
    "cp .env.local /tmp/copy",
    "rm .env.development",
    "sed -i 's/(a: .*) =>/x/' /tmp/a.ts",
    "cat > /tmp/notes.md <<'E'\necho A=1 > .env.local\nE",
    "find . -name '.env*' -print",
    `python3 -c "print(open('.env.local').read())"`,
  ])("allows %s", (command) => {
    expect(decision(command)).toBeUndefined()
  })
})

describe("guard-bash git", () => {
  it.each([
    "git push origin +main",
    "git push --force-with-lease",
    "git -C /tmp/x push -f",
    "git -C /tmp/x clean -fdx",
  ])("denies %s", (command) => {
    expect(decision(command)).toBe("deny")
  })

  it.each([
    "git push -u origin fix/a",
    'git commit -m "docs: say why push --force is refused"',
    "git log -n 5",
    "git push -n",
  ])("allows %s", (command) => {
    expect(decision(command)).toBeUndefined()
  })
})

describe("main checkout guard", () => {
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", ["-C", cwd, ...args], { stdio: "pipe" })
  const main = realpathSync(mkdtempSync(join(tmpdir(), "guard-main-")))
  const worktree = join(main, ".agents/worktrees/x")
  const author = ["-c", "user.name=t", "-c", "user.email=t@example.com"]
  writeFileSync(join(main, "a.ts"), "")
  writeFileSync(join(main, ".gitignore"), ".agents/\nscratch/\n")
  git(main, "init", "-q", "-b", "main")
  git(main, "add", ".")
  git(main, ...author, "commit", "-qm", "x")
  git(main, "worktree", "add", "-q", "-b", "x", worktree)

  it.each([
    "sed -i 's/a/b/' a.ts",
    "perl -pi -e 's/a/b/' a.ts",
    "echo x > a.ts",
    "cat <<'E' > new.ts\nit's text\nE",
    "cat >> a.ts <<E\nx\nE",
    "echo x | tee a.ts",
    "rm a.ts",
    "mv a.ts scratch/",
    "cp /etc/hostname b.ts",
    'git commit -m "fix: a"',
    "git switch x",
    "git checkout -b y",
    `cd ${worktree} && ls; cd ${main} && echo x > a.ts`,
    `(cd ${worktree} && ls) && echo x > a.ts`,
  ])("blocks on main: %s", (command) => {
    expect(writesToMain(command, main, main)).toBe(true)
  })

  it.each([
    "sed -n 1,5p a.ts",
    "sed -i 's/a/b/' /tmp/not-in-the-repo",
    "cat a.ts > /tmp/copy 2>&1",
    "ls missing 2>/dev/null",
    "echo x > scratch/a",
    "awk '$1 > 5' a.ts",
    'node -e "if (2 > 1) console.log(() => 1)"',
    'npm run db:query -- "SELECT * FROM measurements WHERE weight_kg > 80"',
    `cd ${worktree} && echo x > a.ts`,
    `(cd ${worktree} && sed -i 's/a/b/' a.ts)`,
    `git -C ${worktree} commit -m "fix: a"`,
    `echo x > ${worktree}/a.ts`,
    "git worktree add -b z .agents/worktrees/z",
    'git worktree add -b z .agents/worktrees/z && cd .agents/worktrees/z && git commit -m "fix: a"',
    "git pull --ff-only",
    "git log main",
  ])("allows on main: %s", (command) => {
    expect(writesToMain(command, main, main)).toBe(false)
  })

  it("leaves a worktree free, except for files of the main checkout", () => {
    expect(writesToMain("sed -i 's/a/b/' a.ts", worktree, main)).toBe(false)
    expect(writesToMain('git commit -m "fix: a"', worktree, main)).toBe(false)
    expect(writesToMain("git switch -c y", worktree, main)).toBe(false)
    expect(writesToMain(`echo x > ${main}/a.ts`, worktree, main)).toBe(true)
    expect(writesToMain(`git -C ${main} switch x`, worktree, main)).toBe(true)
  })

  it("gives the edit guard only tracked paths of a checkout on main", () => {
    expect(mainCheckoutOf(join(main, "new/dir/a.ts"), main)).toBe(main)
    expect(mainCheckoutOf(join(main, "scratch/a"), main)).toBeNull()
    expect(mainCheckoutOf(join(worktree, "a.ts"), main)).toBeNull()
    expect(mainCheckoutOf("/tmp/a.ts", main)).toBeNull()
  })

  it("ignores other repositories", () => {
    const other = mkdtempSync(join(tmpdir(), "guard-other-"))
    git(other, "init", "-q", "-b", "main")

    expect(writesToMain("echo x > a.ts", other, main)).toBe(false)
  })
})
