import { describe, expect, it } from "vitest"

import { findInstallDrift } from "../../infra/scripts/check-install"

const locked = {
  "": { version: "0.1.0" },
  "apps/web/node_modules/vite": { version: "7.0.0" },
  "node_modules/@esbuild/aix-ppc64": { optional: true, version: "0.25.0" },
  "node_modules/@weekilo/web": {},
  "node_modules/fast-check": { version: "5.0.1" },
}

/** What npm records after installing all of `locked` but `skipped`. */
const installedWithout = (...skipped: string[]) =>
  Object.fromEntries(
    Object.entries(locked).filter(([path]) => !["", ...skipped].includes(path)),
  )

describe("findInstallDrift", () => {
  it("accepts an install with everything the lockfile names", () => {
    expect(findInstallDrift(locked, installedWithout())).toEqual([])
  })

  it("accepts a missing optional package, built for another platform", () => {
    expect(
      findInstallDrift(
        locked,
        installedWithout("node_modules/@esbuild/aix-ppc64"),
      ),
    ).toEqual([])
  })

  it("names a missing package and one at another version, in any workspace", () => {
    expect(
      findInstallDrift(locked, {
        ...installedWithout("node_modules/fast-check"),
        "apps/web/node_modules/vite": { version: "6.3.0" },
        "node_modules/@esbuild/aix-ppc64": {
          optional: true,
          version: "0.24.0",
        },
      }),
    ).toEqual([
      "apps/web/node_modules/vite: 6.3.0 installed, 7.0.0 locked",
      "@esbuild/aix-ppc64: 0.24.0 installed, 0.25.0 locked",
      "fast-check: not installed, 5.0.1 locked",
    ])
  })
})
