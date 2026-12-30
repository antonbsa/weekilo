import { AccountDataRepository } from "../db/repositories/account-data"
import { ApiTokenRepository } from "../db/repositories/api-tokens"
import { GoalRepository } from "../db/repositories/goals"
import { MeasurementRepository } from "../db/repositories/measurements"
import { PushSubscriptionRepository } from "../db/repositories/push-subscriptions"
import { UserRepository } from "../db/repositories/users"
import { WaterContainerRepository } from "../db/repositories/water-containers"
import { WaterLogRepository } from "../db/repositories/water-logs"

/** The repositories one authenticated request uses; all but `users` and `pushSubscriptions` are scoped to its user. */
export type RequestRepositories = {
  accountData: AccountDataRepository
  measurements: MeasurementRepository
  goals: GoalRepository
  apiTokens: ApiTokenRepository
  users: UserRepository
  pushSubscriptions: PushSubscriptionRepository
  waterContainers: WaterContainerRepository
  waterLogs: WaterLogRepository
}

export function createRequestRepositories(
  db: D1Database,
  userId: string,
): RequestRepositories {
  return {
    accountData: new AccountDataRepository(db, userId),
    measurements: new MeasurementRepository(db, userId),
    goals: new GoalRepository(db, userId),
    apiTokens: new ApiTokenRepository(db, userId),
    users: new UserRepository(db),
    pushSubscriptions: new PushSubscriptionRepository(db),
    waterContainers: new WaterContainerRepository(db, userId),
    waterLogs: new WaterLogRepository(db, userId),
  }
}
