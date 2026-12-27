import { parseSeedOptions, type SeedOptions } from "./dates"
import { buildDefaultSeedData, buildResetSql, buildSeedSql } from "./seed-sql"
import {
  applyLocalMigrations,
  executeSql,
  getMeasurementCount,
} from "./wrangler"

type Command = "setup" | "seed" | "reset"

function main(): void {
  const [command, ...args] = process.argv.slice(2)

  if (!isCommand(command)) {
    printUsage()
    process.exit(1)
  }

  const options = parseSeedOptions(args)

  if (command === "setup") {
    applyLocalMigrations()

    const count = getMeasurementCount()
    if (count > 0) {
      console.log(
        `Local D1 already has ${count} measurement(s). Skipping seed; \`npm run db:reset\` replaces them and turns everything on for the dev user.`,
      )
      return
    }

    seed(options)
    return
  }

  if (command === "reset") {
    applyLocalMigrations()
    executeSql(buildResetSql())
    console.log(
      "Cleared local measurements and the dev user's data and settings.",
    )
    seed(options)
    return
  }

  seed(options)
}

function seed({ today, previousWeeks }: SeedOptions): void {
  const data = buildDefaultSeedData(today, previousWeeks)
  executeSql(buildSeedSql(data))
  console.log(
    `Seeded ${data.measurements.length} local mocked measurement(s), plus a goal and water where the dev user had none.`,
  )
}

function isCommand(value: string | undefined): value is Command {
  return value === "setup" || value === "seed" || value === "reset"
}

function printUsage(): void {
  console.log(`Usage:
  npm run db:setup
  npm run db:seed -- --today YYYY-MM-DD --weeks N
  npm run db:reset -- --today YYYY-MM-DD --weeks N

Options:
  --today YYYY-MM-DD  Override today's date for deterministic local data.
  --weeks N           Full weeks of history before the current week (default 13, at least 90 days).`)
}

main()
