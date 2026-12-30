import type * as z from "zod"

import {
  ACCOUNT_FILE_VERSION,
  AccountFile,
  type AccountFileGoal,
} from "@contracts/account-file"
import { createAccountFileError } from "../../http/request-validation"

/** The file in `value`, or an error naming its first problem: the app writes the file, so anything it wouldn't write is damage. */
export function parseAccountFile(value: unknown): AccountFile {
  const version =
    typeof value === "object" && value !== null && "version" in value
      ? value.version
      : undefined

  if (typeof version !== "number") {
    throw createAccountFileError("ACCOUNT_FILE_UNREADABLE")
  }

  if (version !== ACCOUNT_FILE_VERSION) {
    throw createAccountFileError("ACCOUNT_FILE_VERSION_UNSUPPORTED", {
      version,
    })
  }

  const result = AccountFile.safeParse(value)

  if (!result.success) {
    throw invalidAt(pathOf(result.error.issues[0]!))
  }

  const file = result.data
  const repeatedDate = firstRepeated(file.measurements.map(({ date }) => date))
  const repeatedWater = firstRepeated(file.water.map(({ date }) => date))
  const overlapping = firstOverlapping(file.goals)

  if (repeatedDate !== -1) {
    throw invalidAt(["measurements", repeatedDate, "date"])
  }

  if (repeatedWater !== -1) {
    throw invalidAt(["water", repeatedWater, "date"])
  }

  if (overlapping) {
    throw createAccountFileError("ACCOUNT_FILE_GOALS_OVERLAP", {
      date: overlapping.startDate,
    })
  }

  return file
}

/** `["goals", 2, "startDate"]` as `goals[2].startDate`, the way to find it in the file. */
function invalidAt(path: PropertyKey[]) {
  const text = path.reduce<string>(
    (joined, key) =>
      typeof key === "number"
        ? `${joined}[${key}]`
        : joined === ""
          ? String(key)
          : `${joined}.${String(key)}`,
    "",
  )

  return createAccountFileError("ACCOUNT_FILE_INVALID", { path: text })
}

function pathOf(issue: z.core.$ZodIssue): PropertyKey[] {
  // An unknown field is reported on the object that holds it.
  return issue.code === "unrecognized_keys"
    ? [...issue.path, issue.keys[0]!]
    : issue.path
}

/** The position of the first value that already appeared, -1 when all are different. */
function firstRepeated(values: string[]): number {
  const seen = new Set<string>()

  return values.findIndex((value) => seen.size === seen.add(value).size)
}

/** The first goal that starts before the one before it ends; two active goals always overlap, since neither ends. */
function firstOverlapping(goals: AccountFileGoal[]) {
  const byStart = [...goals].sort((a, b) =>
    a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0,
  )

  return byStart.find((goal, index) => {
    const previous = byStart[index - 1]

    return (
      previous !== undefined &&
      (previous.endDate === null || previous.endDate >= goal.startDate)
    )
  })
}
