import { execFileSync, spawnSync } from "node:child_process"
import {
  existsSync,
  globSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs"
import { basename, join } from "node:path"
import { tmpdir } from "node:os"
import { fileURLToPath } from "node:url"
// @ts-expect-error ESLint 8 ships no types.
import { FlatESLint } from "eslint/use-at-your-own-risk"
import { describe, expect, it } from "vitest"
import { parse } from "yaml"

// @ts-expect-error The config is plain JavaScript.
import * as mutation from "../../stryker.config.mjs"
import mutationTests from "../../vitest.mutation.config"

const root = new URL("../../", import.meta.url)
const read = (path: string) => readFileSync(new URL(path, root), "utf8")

/** The non-optional string bindings of `AppBindings`, which are the Worker's secrets. */
function requiredBindings(): string[] {
  const body = read("apps/api/src/types.ts").match(
    /export type AppBindings = \{([\s\S]*?)\n\}/,
  )?.[1]
  return [...(body ?? "").matchAll(/^\s+([A-Z_]+): string$/gm)].map(
    (match) => match[1],
  )
}

describe("worker secrets", () => {
  it("are all checked before a deploy", () => {
    const listed = read("infra/scripts/deploy/check-secrets.mjs")
      .match(/const REQUIRED_SECRETS = \[([\s\S]*?)\]/)?.[1]
      .match(/[A-Z_]+/g)

    expect(requiredBindings().length).toBeGreaterThan(0)
    expect([...(listed ?? [])].sort()).toEqual(requiredBindings().sort())
  })

  it("all have a placeholder in .env.development", () => {
    const env = read(".env.development")

    expect(
      requiredBindings().filter((name) => !env.includes(`${name}=`)),
    ).toEqual([])
  })
})

describe("api dev script", () => {
  // Node aborts on a missing `--env-file` anywhere in argv, so a worktree without .env.local can't start.
  it("spells wrangler's flag --envFile", () => {
    const dev = JSON.parse(read("apps/api/package.json")).scripts.dev

    expect(dev).toContain("--envFile")
    expect(dev).not.toMatch(/--env-file/)
  })
})

describe("web route layout", () => {
  const RESERVED = ["components", "hooks", "lib"]
  const webSrc = "apps/web/src"

  /** Every route folder under apps/web/src/routes, nested routes included, as repo-relative paths. */
  function routeFolders(dir = `${webSrc}/routes`): string[] {
    return readdirSync(new URL(dir, root), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !RESERVED.includes(entry.name))
      .flatMap((entry) => {
        const path = `${dir}/${entry.name}`
        return [path, ...routeFolders(path)]
      })
  }

  const routes = routeFolders()

  /** Files directly inside `dir`, as repo-relative paths. */
  const filesIn = (dir: string) =>
    existsSync(new URL(dir, root))
      ? readdirSync(new URL(dir, root), { withFileTypes: true })
          .filter((entry) => entry.isFile())
          .map((entry) => `${dir}/${entry.name}`)
      : []

  /** Files under `dir` at any depth, as repo-relative paths. */
  const filesUnder = (dir: string) =>
    existsSync(new URL(dir, root))
      ? readdirSync(new URL(dir, root), {
          recursive: true,
          withFileTypes: true,
        })
          .filter((entry) => entry.isFile())
          .map((entry) => `${entry.parentPath}/${entry.name}`)
      : []

  it("keeps only index.tsx in a route root", () => {
    const offenders = routes
      .flatMap(filesIn)
      .filter((file) => basename(file) !== "index.tsx")

    expect(offenders).toEqual([])
  })

  it("gives every non-reserved subfolder its own index.tsx", () => {
    const offenders = routes.filter(
      (route) => !existsSync(new URL(`${route}/index.tsx`, root)),
    )

    expect(offenders).toEqual([])
  })

  it("names every hook in a route hooks/ folder use-*", () => {
    const offenders = routes
      .flatMap((route) => filesUnder(`${route}/hooks`))
      .filter((file) => !basename(file).startsWith("use-"))

    expect(offenders).toEqual([])
  })

  it("keeps .tsx files out of a route lib/ folder", () => {
    const offenders = routes
      .flatMap((route) => filesUnder(`${route}/lib`))
      .filter((file) => file.endsWith(".tsx"))

    expect(offenders).toEqual([])
  })

  it("keeps file names unique across the web source, except index.tsx", () => {
    const byName = new Map<string, string[]>()
    for (const file of filesUnder(webSrc)) {
      byName.set(basename(file), [...(byName.get(basename(file)) ?? []), file])
    }
    const offenders = [...byName]
      .filter(([name, files]) => name !== "index.tsx" && files.length > 1)
      .flatMap(([, files]) => files)

    expect(offenders).toEqual([])
  })

  it("keeps code only one route uses out of the shared lib/ (ADR 0059)", () => {
    const sources = filesUnder(webSrc)
      .filter((file) => /\.tsx?$/.test(file))
      .map((file) => ({
        file: file.slice(file.indexOf(webSrc)),
        source: readFileSync(file, "utf8"),
      }))
    // Nested routes come after their parent, so the last match is the deepest.
    const routeOf = (files: string[]) =>
      routes
        .filter((route) => files.every((file) => file.startsWith(`${route}/`)))
        .at(-1)
    const offenders = filesIn(`${webSrc}/lib`).flatMap((file) => {
      const specifier = `"@/lib/${basename(file).replace(/\.tsx?$/, "")}"`
      const users = sources
        .filter(({ source }) => source.includes(specifier))
        .map((user) => user.file)
      const route = users.length > 0 ? routeOf(users) : undefined

      return route ? [`${file} belongs in ${route}/lib/`] : []
    })

    expect(offenders).toEqual([])
  })

  it("keeps form fields out of plain dialogs, which jump with the iPhone keyboard (use FormSheet, ADR 0065)", () => {
    const field =
      /<(form|input|Input|MlField|NumberField|MaskedNumberInput|Textarea|TimePicker|UnitInput)\b/
    const offenders = filesUnder(webSrc).filter((file) => {
      if (!file.includes("/routes/") || !file.endsWith(".tsx")) {
        return false
      }
      const source = readFileSync(file, "utf8")

      return source.includes('"@/components/ui/dialog"') && field.test(source)
    })

    expect(offenders).toEqual([])
  })
})

describe("source code", () => {
  // Old pt-BR names teach whoever reads the file next to write more of them, in comments and in routes.
  it("names screens and goal types in English", () => {
    const portuguese = JSON.parse(read("domain/locales/pt-BR.json"))
    const names = [
      ...["home", "history", "trends", "settings"].map((tab) => `nav.${tab}`),
      ...["lose", "gain", "maintain"].map((type) => `goal.type.${type}`),
    ].map((key) => portuguese[key] as string)
    // `\\b` ignores accented letters.
    const name = new RegExp(
      `(?<!\\p{L})(${names.join("|")}|Estável|Registro)(?!\\p{L})|path="meta"`,
      "u",
    )
    const files = execFileSync(
      "git",
      ["ls-files", "apps/*/src/**.ts*", "contracts/*.ts", "domain/*.ts"],
      { cwd: root, encoding: "utf8" },
    )
      .split("\n")
      .filter((file) => file && existsSync(new URL(file, root)))

    expect(names).toContain("Tendências")
    expect(files.length).toBeGreaterThan(300)
    expect(files.filter((file) => name.test(read(file)))).toEqual([])
  })
})

describe("test files", () => {
  it("live under tests/, where vitest and playwright look for them", () => {
    const inSrc = ["apps/api/src", "apps/web/src"].flatMap((dir) =>
      readdirSync(new URL(dir, root), { recursive: true })
        .map(String)
        .filter((file) => /\.(test|spec)\.tsx?$/.test(file))
        .map((file) => `${dir}/${file}`),
    )

    expect(inSrc).toEqual([])
  })
})

// Loading the config and its plugins takes seconds on a busy machine, over the default 5s.
describe("eslint", { timeout: 30_000 }, () => {
  // One instance for every case, since each new one reloads the config and its plugins.
  const eslint = new FlatESLint({ cwd: fileURLToPath(root) })

  // Flat config ignores are root-anchored and skip .gitignore, so the main checkout would lint every worktree.
  it("ignores agent worktrees", async () => {
    expect(await eslint.isPathIgnored(".agents/worktrees/x/a.ts")).toBe(true)
  })

  const IMPORT_RULE = "@typescript-eslint/no-restricted-imports"

  // Flat config replaces rule options, so each lib/ entry must still carry the restrictions its path already had.
  it.each(["apps/web/src/routes/home/lib/x.ts", "apps/web/src/lib/x.ts"])(
    "keeps React, api/ and the web restrictions out of %s",
    async (filename) => {
      const rejected = [
        'import { useState } from "react"',
        'import { useQueryClient } from "@tanstack/react-query"',
        'import { getGoal } from "@/api/goal"',
        'import { Goal } from "@contracts/goals"',
        'import { number } from "../number-format"',
      ]

      for (const line of rejected) {
        expect(await lintedRules(filename, `${line}\n`), line).toContain(
          IMPORT_RULE,
        )
      }

      expect(
        await lintedRules(
          filename,
          'import type { FetchResult } from "@/api/goal"\n',
        ),
      ).not.toContain(IMPORT_RULE)
    },
  )

  it("lets only lib/push-device.ts import from api/, still without React", async () => {
    const file = "apps/web/src/lib/push-device.ts"

    expect(
      await lintedRules(file, 'import { x } from "@/api/push"\n'),
    ).not.toContain(IMPORT_RULE)
    expect(
      await lintedRules(file, 'import { useState } from "react"\n'),
    ).toContain(IMPORT_RULE)
  })

  it.each([
    ["apps/web/src/components/shell/x.tsx", true],
    ["apps/web/src/components/shell/crash-screen.tsx", false],
    ["apps/web/src/hooks/use-x.ts", false],
  ])("decides whether %s may reach api/ without a hook", async (...args) => {
    const [filename, isRejected] = args

    for (const line of [
      'import { useQueryClient } from "@tanstack/react-query"',
      'import { outbox } from "@/api/outbox-store"',
    ]) {
      expect(
        (await lintedRules(filename, `${line}\n`)).includes(IMPORT_RULE),
      ).toBe(isRejected)
    }
  })

  it.each([
    ['import * as z from "zod"', true],
    ['import type { ZodType } from "zod"', true],
    ['import { readFileSync } from "node:fs"', true],
    ['export { z } from "zod"', true],
    ['import { Goal } from "../contracts/goals"', true],
    ['import type { Goal } from "../contracts/goals"', false],
    ['import { addDays } from "./date"', false],
  ])("judges %s in domain/", async (line, isRejected) => {
    const rules = await lintedRules("domain/date.ts", `${line}\n`)

    expect(
      rules.some((rule) =>
        [IMPORT_RULE, "no-restricted-syntax"].includes(rule),
      ),
    ).toBe(isRejected)
  })

  it("rejects React imports in a route lib/ and allows them in components/", async () => {
    const code =
      'import { useState } from "react"\n\nexport const x = useState\n'

    expect(
      await lintedRules("apps/web/src/routes/home/lib/x.ts", code),
    ).toContain("@typescript-eslint/no-restricted-imports")
    expect(
      await lintedRules("apps/web/src/routes/home/components/x.tsx", code),
    ).not.toContain("@typescript-eslint/no-restricted-imports")
  })

  /** Whether the lint refuses `code` at `filename` by one of the banned syntaxes or globals. */
  async function isRefused(filename: string, code: string) {
    const rules = await lintedRules(filename, `${code}\n`)

    return rules.some((rule) =>
      ["no-restricted-globals", "no-restricted-syntax"].includes(rule),
    )
  }

  it.each([
    ["new Date()", true],
    ["Date()", true],
    ["Date.now()", true],
    ["Math.random()", true],
    ["performance.now()", true],
    ['fetch("/api/goal")', true],
    ["(1.5).toLocaleString()", true],
    ["new Date(0)", false],
    ["Math.round(1.5)", false],
  ])("judges %s in domain/ and contracts/", async (code, refused) => {
    for (const filename of ["domain/date.ts", "contracts/goals.ts"]) {
      expect(await isRefused(filename, `export const x = ${code}`)).toBe(
        refused,
      )
    }
  })

  it.each([
    ["value.toFixed(1)", true],
    ["value.toLocaleString()", true],
    ["value.toLocaleDateString(language)", true],
    ["new Intl.NumberFormat(language)", true],
    ['Intl.DateTimeFormat("en").format(value)', true],
    ["Intl.DateTimeFormat().resolvedOptions().timeZone", false],
  ])("judges %s in a screen", async (code, refused) => {
    expect(
      await isRefused(
        "apps/web/src/routes/home/x.ts",
        `export const x = ${code}`,
      ),
    ).toBe(refused)
  })

  it("lets only the format modules build a formatter", async () => {
    const code = "export const x = new Intl.NumberFormat(language)"

    for (const name of ["date", "number"]) {
      const filename = `apps/web/src/lib/${name}-format.ts`

      expect(await isRefused(filename, code)).toBe(false)
      expect(await isRefused(filename, "export const x = n.toFixed(1)")).toBe(
        true,
      )
    }
  })

  it.each([
    ["<p>Saved</p>", true],
    ["<p>Água {total}</p>", true],
    ['<p>{"Saved"}</p>', true],
    ['<p>{done ? "Saved" : null}</p>', true],
    [`<p>{\`Total \${total}\`}</p>`, true],
    ['<img alt="Chart" />', true],
    ['<nav aria-label="Main" />', true],
    ['<Field label={done ? "Weight" : other} />', true],
    ['<p>{t("entry.saved")}</p>', false],
    ['<nav aria-label={t("nav.main")} />', false],
    ['<p className="text-sm">{total} · {"—"}</p>', false],
    ["<p>Weekilo</p>", false],
    ["<span>ml</span>", false],
    ['<span>{metric ? "cm" : "ft"}</span>', false],
    ["<code>claude mcp add</code>", false],
  ])("judges the text in %s", async (jsx, refused) => {
    for (const folder of ["components", "routes/home"]) {
      expect(
        await isRefused(
          `apps/web/src/${folder}/x.tsx`,
          `export const x = ${jsx}`,
        ),
      ).toBe(refused)
    }
  })

  it.each([
    ["console.error(error)", true],
    ['console.error("failed", err)', true],
    ["console.error({ error })", true],
    ["console.error({ job, cause: error })", true],
    [`console.error(\`failed: \${error}\`)`, true],
    ["console.error(JSON.stringify(error))", true],
    ["deps.log({ error })", true],
    ["console.error({ error: describeError(error) })", false],
    ["deps.log({ error: describeError(error), job })", false],
    [`console.error(\`\${error.name}: \${error.message}\`)`, false],
  ])("judges the log %s in the API", async (code, refused) => {
    // The second one has its own list, for the code that builds repositories.
    for (const filename of ["app.ts", "features/reminders/daily-reminder.ts"]) {
      expect(await isRefused(`apps/api/src/${filename}`, code)).toBe(refused)
    }
  })

  it.each([
    "apps/api/src/app.ts",
    "domain/date.ts",
    "tests/api/units.test.ts",
    "tests/e2e/fixtures.ts",
  ])("refuses a promise nobody awaits in %s", async (filename) => {
    const code =
      "async function save() {}\n\nexport function x() {\n  save()\n}\n"

    expect(await lintedRules(filename, code)).toContain(
      "@typescript-eslint/no-floating-promises",
    )
    expect(
      await lintedRules(filename, code.replace("  save()", "  return save()")),
    ).not.toContain("@typescript-eslint/no-floating-promises")
  })

  /** Lints `code` as if it lived at `filename` and returns the ids of the rules it breaks. */
  async function lintedRules(
    filename: string,
    code: string,
  ): Promise<string[]> {
    const [result] = await eslint.lintText(code, { filePath: filename })

    return result.messages.map((message: { ruleId: string }) => message.ruleId)
  }

  // zod must stay out of the web bundle, so web may only erase its contracts imports.
  it.each([
    ["apps/web/src/api/x.ts", "@contracts/goals"],
    ["apps/web/src/lib/x.ts", "@contracts/goals"],
  ])("forbids a value import from contracts in %s", async (filename, path) => {
    const rules = await lintedRules(
      filename,
      `import { Goal } from "${path}"\n\nexport const x = Goal\n`,
    )

    expect(rules).toContain("@typescript-eslint/no-restricted-imports")
  })

  it.each(["apps/web/src/api/x.ts", "apps/web/src/lib/x.ts"])(
    "allows type imports from contracts in %s",
    async (filename) => {
      const rules = await lintedRules(
        filename,
        [
          'import type { Goal } from "@contracts/goals"',
          'import { type GoalType } from "@contracts/goals"',
          "",
          "export type X = [Goal, GoalType]",
          "",
        ].join("\n"),
      )

      expect(rules).not.toContain("@typescript-eslint/no-restricted-imports")
    },
  )

  it("keeps the other web import restrictions", async () => {
    const rules = await lintedRules(
      "apps/web/src/x.ts",
      'import { Plus } from "@phosphor-icons/react"\nimport { app } from "../../api/src/app"\n\nexport const x = [Plus, app]\n',
    )

    expect(
      rules.filter(
        (rule) => rule === "@typescript-eslint/no-restricted-imports",
      ),
    ).toHaveLength(3)
  })

  it("rejects crypto.randomUUID in web source", async () => {
    expect(
      await lintedRules(
        "apps/web/src/hooks/x.ts",
        "export const id = crypto.randomUUID()\n",
      ),
    ).toContain("no-restricted-syntax")
  })

  it("rejects a raw <button> in a route and allows it in components/", async () => {
    const code = 'export const x = <button type="button" />\n'

    expect(await lintedRules("apps/web/src/routes/home/x.tsx", code)).toContain(
      "no-restricted-syntax",
    )
    expect(
      await lintedRules("apps/web/src/components/x.tsx", code),
    ).not.toContain("no-restricted-syntax")
  })

  it("keeps the web syntax restrictions in routes", async () => {
    expect(
      await lintedRules(
        "apps/web/src/routes/home/x.ts",
        "export const id = crypto.randomUUID()\n",
      ),
    ).toContain("no-restricted-syntax")
  })

  // The web app reaches its own source and the shared root code only through aliases.
  /** How many of `specifiers`, imported together at `filename`, the import rule rejects. */
  async function rejectedImports(filename: string, specifiers: string[]) {
    const rules = await lintedRules(
      filename,
      specifiers.map((specifier) => `import "${specifier}"\n`).join(""),
    )

    return rules.filter((rule) => rule.endsWith("no-restricted-imports")).length
  }

  it("rejects relative imports in web source", async () => {
    const relative = [
      "./number-format",
      "../api/client",
      "../../../../domain/goal",
      ".",
      "..",
      "./",
      "../",
    ]

    expect(await rejectedImports("apps/web/src/lib/sample.ts", relative)).toBe(
      relative.length,
    )
    expect(
      await lintedRules(
        "apps/web/src/routes/home/sample.tsx",
        'import "../x"\n',
      ),
    ).toContain("@typescript-eslint/no-restricted-imports")
    expect(
      await lintedRules(
        "apps/web/src/lib/sample.ts",
        'import "@/lib/number-format"\n',
      ),
    ).not.toContain("@typescript-eslint/no-restricted-imports")
  })

  // The db folder has its own rule options, which could drop the ban.
  it.each([
    "apps/api/src/features/goals/routes.ts",
    "apps/api/src/db/repositories/goals.ts",
  ])(
    "makes %s import root shared code through the aliases",
    async (filename) => {
      const relative = [
        "../../../../../domain/goal",
        "../../../../../contracts/goals",
        "../../../../../infra/errors",
      ]
      const allowed = ["@domain/goal", "@contracts/goals", "@errors", "../x"]

      expect(await rejectedImports(filename, relative)).toBe(relative.length)
      expect(await rejectedImports(filename, allowed)).toBe(0)
    },
  )

  // Existing files, since these are linted with types.
  it.each(["tests/e2e/wide/home.spec.ts", "tests/e2e-api/session.spec.ts"])(
    "rejects a fixed wait in %s",
    async (filename) => {
      expect(
        await lintedRules(
          filename,
          "export const x = (page) => page.waitForTimeout(1)\n",
        ),
      ).toContain("no-restricted-syntax")
    },
  )
})

describe("CI Playwright image", () => {
  // The image's browsers fit only its own Playwright release, so a lockfile bump alone fails E2E only on CI.
  it("matches the locked @playwright/test version", () => {
    const locked = JSON.parse(read("package-lock.json")).packages[
      "node_modules/@playwright/test"
    ].version
    const jobs: Record<string, { container?: { image: string } }> = parse(
      read(".github/workflows/tests.yaml"),
    ).jobs
    const images = Object.values(jobs).flatMap(
      (job) => job.container?.image ?? [],
    )

    expect(images.length).toBeGreaterThan(0)
    expect(images).toEqual(
      images.map(() => `mcr.microsoft.com/playwright:v${locked}-noble`),
    )
  })
})

describe("mutation tests", () => {
  const workflow = read(".github/workflows/mutation-tests.yaml")
  const { paths } = parse(workflow).on.pull_request as { paths: string[] }
  const matching = (pattern: string) =>
    globSync(pattern, { cwd: fileURLToPath(root) })

  // GitHub reads no braces in a path filter, and a pattern that matches nothing only leaves files out.
  it("start from paths that exist, spelled the way GitHub reads them", () => {
    expect(
      paths.filter((path) => /[{}]/.test(path) || matching(path).length === 0),
    ).toEqual([])
  })

  it("start when any file they break or run changes", () => {
    const triggers = new Set(paths.flatMap(matching))

    for (const pattern of [
      ...mutation.default.mutate,
      ...(mutationTests.test?.include ?? []),
    ]) {
      expect(matching(pattern), pattern).not.toEqual([])
      expect(
        matching(pattern).filter((file) => !triggers.has(file)),
        pattern,
      ).toEqual([])
    }
  })

  it("run every scope", () => {
    const { matrix } = parse(workflow).jobs.mutation.strategy

    expect(matrix.scope).toEqual(Object.keys(mutation.SCOPES))
  })
})

describe("release deploy", () => {
  const { jobs } = parse(read(".github/workflows/deploy-release.yaml"))

  /** Runs the lookup step against a fake `gh` that answers `runs` in order, and returns its exit status and output. */
  function lookUp(...runs: string[]) {
    const dir = mkdtempSync(join(tmpdir(), "main-checks-"))
    const output = join(dir, "output")
    writeFileSync(join(dir, "runs"), `${runs.join("\n")}\n`)
    writeFileSync(output, "")
    const stubs = `cd "${dir}"
gh() { head -n 1 runs; sed -i.bak 1d runs; }
sleep() { :; }
`
    const { status } = spawnSync(
      "bash",
      ["-e", "-c", stubs + jobs["main-checks"].steps[0].run],
      { env: { ...process.env, GITHUB_OUTPUT: output }, timeout: 10_000 },
    )

    return { output: readFileSync(output, "utf8").trim(), status }
  }

  it("trusts a green commit, waiting while its checks run", () => {
    expect(
      lookUp("queued/null u", "in_progress/null u", "completed/success u"),
    ).toEqual({ output: "passed=true", status: 0 })
  })

  it("asks for the checks when the commit has no result on main", () => {
    const unchecked = { output: "passed=false", status: 0 }

    expect(lookUp("null/null null")).toEqual(unchecked)
    expect(lookUp("completed/cancelled u")).toEqual(unchecked)
  })

  it("fails on a red commit", () => {
    expect(lookUp("completed/failure u")).toEqual({ output: "", status: 1 })
    expect(lookUp("completed/timed_out u").status).toBe(1)
  })

  // Without `needs` or with a looser `if`, a failed lookup or check would still reach production.
  it("deploys only after the lookup and the checks", () => {
    for (const check of ["code-quality", "tests"]) {
      expect(jobs[check].needs).toEqual(["main-checks"])
      expect(jobs[check].if).toBe("needs.main-checks.outputs.passed != 'true'")
    }
    expect(jobs.deploy.needs).toEqual(["main-checks", "code-quality", "tests"])
    expect(jobs.deploy.if).toContain("!failure() && !cancelled()")
  })
})

describe("deploy credentials", () => {
  // A repository secret is readable by a workflow on any pushed branch; an environment's only by the refs it allows.
  it("are read only by jobs that name their GitHub environment", () => {
    const dir = new URL(".github/workflows/", root)
    const jobs = readdirSync(dir).flatMap((file) =>
      Object.entries<{ environment?: string }>(
        parse(readFileSync(new URL(file, dir), "utf8")).jobs,
      )
        .filter(([, job]) =>
          /secrets\.(?!GITHUB_TOKEN\b)/.test(JSON.stringify(job)),
        )
        .map(([name, job]) => `${file} ${name}: ${job.environment}`),
    )

    expect(jobs).toEqual([
      "backup-d1.yaml backup: backup",
      "deploy-preview.yaml deploy: preview",
      "deploy-release.yaml deploy: production",
    ])
  })
})

describe("pre-commit hook", () => {
  /** Runs `.husky/pre-commit` in a new repository on `branch`, with a stand-in for `npx`, and returns its exit status. */
  function commitOn(branch: string) {
    const dir = mkdtempSync(join(tmpdir(), "pre-commit-"))
    spawnSync("git", ["init", "-q", "-b", branch, dir])
    writeFileSync(join(dir, "npx"), "#!/bin/sh\nexit 0\n", { mode: 0o755 })
    return spawnSync("sh", [new URL(".husky/pre-commit", root).pathname], {
      cwd: dir,
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}` },
    }).status
  }

  it("refuses a commit on main and lets a branch through", () => {
    expect(commitOn("main")).toBe(1)
    expect(commitOn("fix/a")).toBe(0)
  })
})

describe("commit-msg hook", () => {
  /** Runs `.husky/commit-msg` on `message` and returns its exit status. */
  function check(message: string) {
    const file = join(mkdtempSync(join(tmpdir(), "commit-msg-")), "MSG")
    writeFileSync(file, message)
    return spawnSync("sh", [new URL(".husky/commit-msg", root).pathname, file])
      .status
  }

  it("accepts a Conventional Commit subject", () => {
    expect(check("feat(web): show the goal on Início\n\n- why")).toBe(0)
    expect(check("Merge branch 'main' into x")).toBe(0)
  })

  it("rejects an unknown type, a trailing period or a long subject", () => {
    expect(check("update stuff")).toBe(1)
    expect(check("feat: add a thing.")).toBe(1)
    expect(check(`fix: ${"a".repeat(70)}`)).toBe(1)
  })

  it("rejects a Co-Authored-By trailer", () => {
    expect(check("fix: a\n\nCo-Authored-By: Someone <a@b.c>")).toBe(1)
  })
})

describe("agent instructions", () => {
  const files = globSync("{,apps/*/}AGENTS.md", { cwd: fileURLToPath(root) })
  const scripts = (path: string) =>
    Object.keys(JSON.parse(read(path)).scripts ?? {})
  const manifests = [
    "package.json",
    "apps/api/package.json",
    "apps/web/package.json",
  ].map((path) => JSON.parse(read(path)))
  const dependencies = manifests.flatMap((manifest) => [
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.devDependencies ?? {}),
  ])
  // Build output, local D1 state and agent scratch space are gitignored, so they exist only after a run.
  const generated = /^\.agents\/|(^|\/)(dist|\.wrangler|\.e2e-state)(\/|$)/
  const npmScripts = new Set([
    ...scripts("package.json"),
    ...scripts("apps/api/package.json"),
    ...scripts("apps/web/package.json"),
  ])

  // Prose isn't compiled, so a rename leaves it pointing at nothing.
  it("name only paths that exist", () => {
    const missing = files.flatMap((file) =>
      [...read(file).matchAll(/`([\w.@-]+(?:\/[\w.@-]+)+\/?)`/g)]
        .map((match) => match[1])
        .filter(
          (path) =>
            !generated.test(path) &&
            !dependencies.some((name) => path.startsWith(`${name}/`)),
        )
        .filter((path) => !existsSync(new URL(path, root)))
        .map((path) => `${file}: ${path}`),
    )

    expect(missing).toEqual([])
  })

  it("name only npm scripts that exist", () => {
    const missing = files.flatMap((file) =>
      [...read(file).matchAll(/npm run ([\w:-]*\w)/g)]
        .map((match) => match[1])
        .filter((name) => !npmScripts.has(name))
        .map((name) => `${file}: npm run ${name}`),
    )

    expect(missing).toEqual([])
  })
})
