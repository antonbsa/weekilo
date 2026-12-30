import type { RequestRepositories } from "./http/request-repositories"
import type { User } from "./db/repositories/users"

export type AppBindings = {
  DB: D1Database
  /** Clients, connections and tokens of the OAuth server; the library reads it by this name. */
  OAUTH_KV: KVNamespace
  /** Optional: the address of a monitor that alerts when the cron jobs stop calling it. */
  CRON_HEARTBEAT_URL?: string
  /** Enables `POST /api/auth/dev-login`; set to "true" only in `.env.development`. */
  DEV_LOGIN_ENABLED?: string
  GITHUB_CLIENT_ID: string
  GITHUB_CLIENT_SECRET: string
  GOOGLE_CLIENT_ID: string
  GOOGLE_CLIENT_SECRET: string
  /** VAPID application server key (base64url, uncompressed P-256 point) browsers subscribe with. */
  VAPID_PUBLIC_KEY: string
  /** The matching private scalar `d` (base64url) the sender signs its VAPID JWT with. */
  VAPID_PRIVATE_KEY: string
}

export type AppEnv = {
  Bindings: AppBindings
  Variables: {
    /** Set by `requireSession` or `requireApiToken`, together with `user` and `repositories`. */
    userId: string
    /** The authenticated user, loaded once per request. */
    user: User
    /** Set with `userId`, so a handler never builds a repository. */
    repositories: RequestRepositories
  }
}
