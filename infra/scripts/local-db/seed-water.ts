import { parseIsoDate, toIsoDate } from "./dates"
import type { SeedMeasurement, SeedWaterLog } from "./types"
import { seedIdPrefix } from "./types"

type Drink = { amountMl: number; hour: number; minute: number }

// Totals of 1,500 to 3,000 ml, so past days fall on both sides of the target.
const pastDays: Drink[][] = [
  [drink(8, 0, 500), drink(13, 0, 1000), drink(18, 0, 1000)],
  [drink(9, 0, 500), drink(15, 0, 1000)],
  [drink(8, 30, 1000), drink(14, 0, 1000), drink(19, 0, 1000)],
  [drink(8, 0, 1000), drink(16, 30, 1000), drink(20, 0, 250)],
]
const currentDay: Drink[] = [drink(8, 0, 500), drink(10, 30, 500)]

/** One to three logs for each seeded day, in the machine's time zone; today gets only those already past at `now`. */
export function buildDefaultSeedWaterLogs(
  measurements: SeedMeasurement[],
  today: Date,
  now: Date,
): SeedWaterLog[] {
  const todayDate = toIsoDate(today)

  return measurements.flatMap(({ date }, dayIndex) => {
    const drinks =
      date === todayDate ? currentDay : pastDays[dayIndex % pastDays.length]!

    return drinks
      .map(({ amountMl, hour, minute }, index) => {
        const loggedAt = parseIsoDate(date)
        loggedAt.setHours(hour, minute)

        return {
          id: `${seedIdPrefix}${date}:${index}`,
          amountMl,
          loggedAt: loggedAt.toISOString(),
          date,
        }
      })
      .filter(({ loggedAt }) => loggedAt <= now.toISOString())
  })
}

function drink(hour: number, minute: number, amountMl: number): Drink {
  return { amountMl, hour, minute }
}
