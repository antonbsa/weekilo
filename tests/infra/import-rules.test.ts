import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative } from "node:path"

import { cruise } from "dependency-cruiser"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

// @ts-expect-error The config is a plain JS module.
import config from "../../.dependency-cruiser.mjs"

const ENTRY = "apps/web/src/main.tsx"
const OVERVIEW = "apps/web/src/routes/home/lib/overview.ts"
const WATER = "apps/web/src/routes/settings/water/index.tsx"
const SHARED = "apps/web/src/lib/shared.ts"
const GOALS = "apps/api/src/features/goals/save-goal.ts"
const GOAL_ROUTES = "apps/api/src/features/goals/routes.ts"
const HISTORY = "apps/api/src/features/history/history.ts"

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "import-rules-"))
})

afterEach(() => {
  rmSync(root, { force: true, recursive: true })
})

const write = (file: string, text: string) => {
  mkdirSync(dirname(join(root, file)), { recursive: true })
  writeFileSync(join(root, file), text)
}

const importOf = (from: string, to: string, kind = "import") => {
  const path = relative(dirname(from), to).replace(/\.tsx?$/, "")

  return `${kind} { x } from "${path.startsWith(".") ? path : `./${path}`}"\n`
}

/** The rules broken by a source tree where only these imports exist. */
async function brokenRules(
  imports: [from: string, to: string, kind?: string][],
  { unused = false } = {},
) {
  const files = new Map<string, string>()

  for (const [from, to, kind] of imports) {
    files.set(from, (files.get(from) ?? "") + importOf(from, to, kind))
    files.set(to, files.get(to) ?? "")
  }

  for (const [file, text] of files) {
    write(file, `${text}export const x = 1\n`)
  }

  const { output } = await cruise(
    ["apps", "contracts", "domain"].filter((folder) =>
      [...files.keys()].some((file) => file.startsWith(folder)),
    ),
    {
      ...config.options,
      tsConfig: undefined,
      baseDir: root,
      ruleSet: { forbidden: config.forbidden },
      validate: true,
    },
  )

  if (typeof output === "string") {
    throw new Error(output)
  }

  const names = output.summary.violations.map(({ rule }) => rule.name)

  return [...new Set(names)].filter(
    (name) => unused || name !== "no-unused-modules",
  )
}

describe("an import the architecture forbids", () => {
  it.each<[rule: string, imports: [string, string, string?][]]>([
    [
      "no-cycles",
      [
        [SHARED, "apps/web/src/lib/other.ts", "import type"],
        ["apps/web/src/lib/other.ts", SHARED, "import type"],
      ],
    ],
    [
      "no-cycles-in-shared-code",
      [
        ["domain/goal.ts", "domain/week.ts"],
        ["domain/week.ts", "domain/goal.ts"],
      ],
    ],
    [
      "no-import-between-routes",
      [["apps/web/src/routes/trends/index.tsx", OVERVIEW]],
    ],
    [
      "no-import-between-nested-routes",
      [[WATER, "apps/web/src/routes/settings/fields/lib/order.ts"]],
    ],
    [
      "no-import-between-nested-routes",
      [["apps/web/src/routes/settings/lib/a.ts", WATER]],
    ],
    [
      "no-import-from-a-nested-route",
      [["apps/web/src/routes/settings/index.tsx", WATER]],
    ],
    ["shared-web-code-knows-no-route", [[SHARED, OVERVIEW]]],
    [
      "lib-and-api-use-no-hook-or-component",
      [[OVERVIEW, "apps/web/src/hooks/use-week.ts", "import type"]],
    ],
    [
      "lib-and-api-use-no-hook-or-component",
      [["apps/web/src/api/water.ts", "apps/web/src/components/row.tsx"]],
    ],
    [
      "hooks-use-no-component",
      [["apps/web/src/hooks/use-week.ts", "apps/web/src/components/row.tsx"]],
    ],
    ["no-import-of-another-feature-s-routes", [[HISTORY, GOAL_ROUTES]]],
    [
      "no-features-that-import-each-other",
      [
        [GOAL_ROUTES, HISTORY],
        ["apps/api/src/features/history/routes.ts", GOALS],
      ],
    ],
    ["http-uses-no-feature", [["apps/api/src/http/credentials.ts", GOALS]]],
    [
      "db-uses-no-other-api-code",
      [["apps/api/src/db/client.ts", "apps/api/src/types.ts", "import type"]],
    ],
  ])("breaks %s", async (rule, imports) => {
    expect(await brokenRules(imports)).toEqual([rule])
  })

  it("leaves a module no entry point reaches", async () => {
    const imports: [string, string][] = [
      [ENTRY, SHARED],
      ["apps/web/src/lib/dead.ts", "apps/web/src/lib/dead-too.ts"],
    ]

    expect(await brokenRules(imports, { unused: true })).toEqual([
      "no-unused-modules",
    ])
  })
})

it("allows what patterns.md does", async () => {
  expect(
    await brokenRules(
      [
        [ENTRY, "apps/web/src/routes/home/index.tsx"],
        [ENTRY, "apps/web/src/routes/settings/index.tsx"],
        [ENTRY, WATER],
        ["apps/web/src/routes/home/index.tsx", OVERVIEW],
        [OVERVIEW, SHARED],
        [
          "apps/web/src/routes/settings/index.tsx",
          "apps/web/src/routes/settings/components/row.tsx",
        ],
        [WATER, "apps/web/src/routes/settings/components/row.tsx"],
        [ENTRY, "contracts/goals.ts"],
        ["contracts/goals.ts", "domain/goal.ts"],
        ["domain/goal.ts", "contracts/goals.ts", "import type"],
        ["apps/api/src/index.ts", GOAL_ROUTES],
        [GOAL_ROUTES, GOALS],
        [GOALS, HISTORY],
        [GOALS, "apps/api/src/db/client.ts"],
        [GOALS, "apps/api/src/http/credentials.ts"],
      ],
      { unused: true },
    ),
  ).toEqual([])
})
