import type { DeviceWaterLog } from "@/lib/water-queue"

export type WaterLogStack = {
  count: number
  /** The first log given, which stands for the stack. */
  log: DeviceWaterLog
  totalMl: number
}

/** Stacks the logs of one Container and amount made in the same clock minute, keeping the order given. */
export function stackWaterLogs(
  logs: readonly DeviceWaterLog[],
): WaterLogStack[] {
  const stacks = new Map<string, WaterLogStack>()

  for (const log of logs) {
    const key = JSON.stringify([
      Math.floor(Date.parse(log.loggedAt) / 60_000),
      log.containerName ?? null,
      log.amountMl,
    ])
    const stack = stacks.get(key)

    if (stack) {
      stack.count += 1
      stack.totalMl += log.amountMl
    } else {
      stacks.set(key, { count: 1, log, totalMl: log.amountMl })
    }
  }

  return [...stacks.values()]
}
