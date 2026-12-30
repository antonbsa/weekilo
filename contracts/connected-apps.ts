import * as z from "zod"

/** An app the user connected by signing in, one per connection; it never carries a credential. */
export const ConnectedApp = z.strictObject({
  id: z.string(),
  /** Declared by the app itself; null when it gave none. */
  name: z.string().nullable(),
  connectedAt: z.string(),
})
export type ConnectedApp = z.infer<typeof ConnectedApp>

/** Response of `GET /api/connected-apps`, oldest connection first. */
export const ConnectedAppListResponse = z.strictObject({
  items: z.array(ConnectedApp),
})
export type ConnectedAppListResponse = z.infer<typeof ConnectedAppListResponse>
