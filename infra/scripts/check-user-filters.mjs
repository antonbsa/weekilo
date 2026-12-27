#!/usr/bin/env node
/**
 * Fails if the user-isolation tests still pass with one of the repositories'
 * user filters removed, which would let that filter disappear unnoticed.
 * Each filter is removed in memory, in its own Vitest project; no file changes.
 *
 * Usage: node infra/scripts/check-user-filters.mjs
 */

import { readdirSync, readFileSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const REPOSITORIES = join(ROOT, "apps/api/src/db/repositories")
const ISOLATION_TESTS = "tests/api/user-isolation.test.ts"

/** Filters whose removal no test can observe, by `<file> <method>`, with the reason. */
const REDUNDANT = {
  "measurements.ts readJointPain":
    "the joints are matched to the user's own rows by measurement id",
  "push-subscriptions.ts upsert":
    "endpoints are unique, and the statement before it moved this one to the user",
}

const FILTERS = [
  {
    pattern: /\beq\(\s*(?:\w+\.userId|users\.id),\s*[\w.]+,?\s*\)/g,
    without: "undefined",
  },
  { pattern: /\$\{\w+\.userId\} = \$\{[\w.]+\}/g, without: "1 = 1" },
]
const METHOD = /^ {2}(?:private )?(?:async )?(\w+)\(/gm

/**
 * Every comparison with a user id in a repository's source.
 * @param {string} source
 * @returns {{ start: number, end: number, line: number, method: string, without: string }[]}
 */
export function findUserFilters(source) {
  return FILTERS.flatMap(({ pattern, without }) =>
    [...source.matchAll(pattern)].map((match) => {
      const before = source.slice(0, match.index)

      return {
        start: match.index,
        end: match.index + match[0].length,
        line: before.split("\n").length,
        method: [...before.matchAll(METHOD)].at(-1)?.[1] ?? "",
        without,
      }
    }),
  ).sort((a, b) => a.start - b.start)
}

/**
 * One line per filter the tests don't protect, and per redundant entry that no longer holds.
 * @param {{ key: string, name: string, caught: boolean }[]} filters
 * @param {Record<string, string>} redundant
 * @returns {string[]}
 */
export function findProblems(filters, redundant) {
  return [
    ...filters
      .filter(({ key, caught }) => !caught && !Object.hasOwn(redundant, key))
      .map(
        ({ name }) => `${name}: no isolation test fails without this filter`,
      ),
    ...Object.keys(redundant)
      .filter((key) => !filters.some((f) => f.key === key && !f.caught))
      .map(
        (key) =>
          `${key}: listed as redundant, but it isn't there or a test covers it`,
      ),
  ]
}

function readFilters() {
  return readdirSync(REPOSITORIES).flatMap((file) => {
    const path = join(REPOSITORIES, file)

    return findUserFilters(readFileSync(path, "utf8")).map((filter) => ({
      ...filter,
      key: `${file} ${filter.method}`,
      name: `${relative(ROOT, path)}:${filter.line} (${filter.method})`,
      path,
    }))
  })
}

/** Runs before esbuild, so the offsets of the file on disk still hold. */
function withoutFilter({ path, start, end, without }) {
  return {
    name: "without-user-filter",
    enforce: "pre",
    transform: (code, id) =>
      id === path ? code.slice(0, start) + without + code.slice(end) : null,
  }
}

async function runIsolationTests(filters) {
  const { startVitest } = await import("vitest/node")
  const project = (name, plugins) => ({
    extends: true,
    plugins,
    test: { name },
  })
  const vitest = await startVitest("test", [ISOLATION_TESTS], {
    config: join(ROOT, "vitest.config.ts"),
    projects: [
      project("unchanged", []),
      ...filters.map((filter) => project(filter.name, [withoutFilter(filter)])),
    ],
    reporters: [{}],
    root: ROOT,
    watch: false,
  })
  const failed = new Map()

  for (const file of vitest.state.getTestModules()) {
    if (file.errors().length > 0) {
      throw new Error(`${file.project.name}: ${file.errors()[0].message}`)
    }

    failed.set(
      file.project.name,
      [...file.children.allTests("failed")].map((test) => test.fullName),
    )
  }

  await vitest.close()

  return failed
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const filters = readFilters()
  const failed = await runIsolationTests(filters)

  if (
    failed.size !== filters.length + 1 ||
    failed.get("unchanged").length > 0
  ) {
    console.error(
      `${ISOLATION_TESTS} must pass before its filters are checked.`,
    )
    process.exit(1)
  }

  const problems = findProblems(
    filters.map(({ key, name }) => ({
      key,
      name,
      caught: failed.get(name).length > 0,
    })),
    REDUNDANT,
  )

  if (problems.length > 0) {
    console.error(problems.join("\n"))
    process.exit(1)
  }

  console.log(`${filters.length} user filters checked.`)
  process.exit(0)
}
