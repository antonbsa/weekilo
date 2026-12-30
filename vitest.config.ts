import { fileURLToPath } from "node:url"

import { defineConfig } from "vitest/config"

import { assertInstallIsCurrent } from "./infra/scripts/check-install"

assertInstallIsCurrent()

const fromRoot = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      "@": fromRoot("./apps/web/src"),
      "@domain": fromRoot("./domain"),
      "@contracts": fromRoot("./contracts"),
      "@errors": fromRoot("./infra/errors.ts"),
      "cloudflare:workers": fromRoot("./tests/api/cloudflare-workers.ts"),
    },
  },
  test: {
    // Vite only applies the alias above inside a dependency it processes.
    server: { deps: { inline: ["@cloudflare/workers-oauth-provider"] } },
    setupFiles: ["./tests/api/setup.ts"],
    include: [
      "tests/api/**/*.test.ts",
      "tests/web/**/*.test.ts",
      "tests/infra/**/*.test.ts",
    ],
  },
})
