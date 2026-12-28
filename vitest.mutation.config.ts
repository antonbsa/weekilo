import { mergeConfig } from "vitest/config"

import config from "./vitest.config"

const mutationConfig = mergeConfig(config, {
  // The simulation runs once per broken line, so a few fixed runs replace the random ones.
  test: { env: { SIMULATION_RUNS: "30" } },
})

// Assigned, because a merge would add to the full list.
mutationConfig.test.include = [
  "tests/api/goal-*.test.ts",
  "tests/web/{goal-*,measurement-writes,offline-queues,outbox*,profile-queue*,stored-queues,unconfirmed-writes,water-queue,water-sync}.test.ts",
]

export default mutationConfig
