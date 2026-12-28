import { readFileSync } from "node:fs"
import { join, resolve } from "node:path"

const ROOT = resolve(import.meta.dirname, "../..")

type LockedPackages = Record<string, { optional?: boolean; version?: string }>

/** The packages whose installed version is not the locked one. Optional ones may be absent: most are builds for other platforms. */
export function findInstallDrift(
  locked: LockedPackages,
  installed: LockedPackages,
): string[] {
  return Object.entries(locked).flatMap(([path, { optional, version }]) => {
    const found = installed[path]

    // The root project has no entry of its own among the installed ones.
    if (path === "" || (found ? found.version === version : optional)) {
      return []
    }

    const name = path.replace(/^node_modules\//, "")

    return `${name}: ${found ? `${found.version} installed` : "not installed"}, ${version} locked`
  })
}

function readPackages(path: string): LockedPackages {
  try {
    return JSON.parse(readFileSync(join(ROOT, path), "utf8")).packages
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return {}
    }

    throw error
  }
}

/** Stops a test run over dependencies older than the lockfile, which otherwise fails far from the cause. */
export function assertInstallIsCurrent() {
  const drift = findInstallDrift(
    readPackages("package-lock.json"),
    // What npm last installed, in the lockfile's own format.
    readPackages("node_modules/.package-lock.json"),
  )

  if (drift.length > 0) {
    const shown = drift.slice(0, 5).map((line) => `  ${line}`)
    const rest = drift.length - shown.length

    throw new Error(
      [
        "node_modules is behind package-lock.json. Run `nvm use && npm ci`, then try again.",
        ...shown,
        ...(rest > 0 ? [`  and ${rest} more`] : []),
      ].join("\n"),
    )
  }
}
