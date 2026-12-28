import { createHash } from "node:crypto"
import { resolve } from "node:path"

const ROOT = resolve(import.meta.dirname, "../..")

// Below the ports the system hands out, and clear of the dev servers.
const FIRST_PORT = 20_000
const PORTS_PER_TIER = 5_000

/**
 * The port a tier's server takes in this checkout, always the same one: parallel worktrees don't meet,
 * while a second run in one checkout still finds it busy instead of rebuilding the app under the first.
 */
export function checkoutPort(tier: "mocked" | "real-api", root = ROOT): number {
  const hash = createHash("sha256").update(root).digest().readUInt32BE()
  const offset = tier === "mocked" ? 0 : PORTS_PER_TIER

  return FIRST_PORT + offset + (hash % PORTS_PER_TIER)
}

/** The flags that take no value; a word after any other one belongs to it. */
const SWITCH =
  /^(-[ux]|--(debug|fail-on-flaky-tests|forbid-only|fully-parallel|headed|ignore-snapshots|last-failed|list|no-deps|only-changed|pass-with-no-tests|quiet|ui|update-snapshots)|--.+=.*)$/

/** The filter of a `playwright test` command line that also matches the checkout's own path, and so every spec in it. */
export function findFilterOfEverySpec(
  argv: string[],
  root = ROOT,
): string | undefined {
  const start = argv.indexOf("test")

  return start === -1
    ? undefined
    : argv.slice(start + 1).find((arg, i, args) => {
        const previous = args[i - 1] ?? ""
        const isValue = previous.startsWith("-") && !SWITCH.test(previous)

        return (
          !arg.startsWith("-") &&
          !isValue &&
          root.toLowerCase().includes(arg.toLowerCase())
        )
      })
}

/** Stops a filtered run that would run the whole suite and pass as if filtered. */
export function assertFilterSelects() {
  const filter = findFilterOfEverySpec(process.argv)

  if (filter !== undefined) {
    throw new Error(
      `"${filter}" is also in this checkout's path, so it would run every spec. Filter by path, such as tests/e2e/water.spec.ts.`,
    )
  }
}
