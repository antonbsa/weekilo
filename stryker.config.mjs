/** The share of broken lines the tests must notice, a little under the measured one; raise it when the score goes up. */
export const SCOPES = {
  goals: { floor: 89, mutate: ["domain/goal.ts", "domain/goal-progress.ts"] },
  stores: {
    floor: 68,
    mutate: [
      "apps/web/src/api/{outbox,profile-queue,water-queue}-store.ts",
      "apps/web/src/api/measurement-writes.ts",
    ],
  },
  sync: {
    floor: 85,
    mutate: [
      "apps/web/src/lib/outbox.ts",
      "apps/web/src/lib/{profile,water}-queue.ts",
      "apps/web/src/lib/{outbox,water}-sync.ts",
    ],
  },
}

const { MUTATION_SCOPE } = process.env
const scope = SCOPES[MUTATION_SCOPE]

if (MUTATION_SCOPE && !scope) {
  throw new Error(`No mutation scope named ${MUTATION_SCOPE}.`)
}

/** @type {import("@stryker-mutator/api/core").PartialStrykerOptions} */
export default {
  mutate:
    scope?.mutate ?? Object.values(SCOPES).flatMap(({ mutate }) => mutate),
  thresholds: { high: 90, low: 80, break: scope?.floor ?? null },
  testRunner: "vitest",
  vitest: { configFile: "vitest.mutation.config.ts" },
  concurrency: 4,
  // A line that runs once, at import, would rerun every test.
  ignoreStatic: true,
  incremental: true,
  // One file per scope, since the score counts everything in it.
  incrementalFile: `reports/mutation/${MUTATION_SCOPE ?? "all"}.json`,
  htmlReporter: { fileName: "reports/mutation/mutation.html" },
  reporters: ["clear-text", "html"],
  clearTextReporter: { logTests: false, reportTests: false },
}
