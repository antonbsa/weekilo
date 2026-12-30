import * as z from "zod"

/** Where the browser goes next, back to the client that asked for access. */
export const ConsentDecisionResponse = z.strictObject({
  redirectTo: z.string(),
})
export type ConsentDecisionResponse = z.infer<typeof ConsentDecisionResponse>

export const ConsentDetails = z.strictObject({
  /** Identifies this consent in the decision; works once, in the browser that opened it. */
  handle: z.string(),
  /** Declared by the client itself; null when it gave none. */
  clientName: z.string().nullable(),
  /** The domain serving the client's metadata document, or null when nothing proves its identity. */
  verifiedDomain: z.string().nullable(),
  redirectHost: z.string(),
  /** Whether the access goes to the user's own computer. */
  isLoopback: z.boolean(),
})
export type ConsentDetails = z.infer<typeof ConsentDetails>

/** A request the client has to fix redirects back to it instead of asking for consent. */
export const ConsentResponse = z.union([
  ConsentDetails,
  ConsentDecisionResponse,
])
export type ConsentResponse = z.infer<typeof ConsentResponse>

export const ConsentDecisionRequest = z.object({
  handle: z.string().min(1).max(100),
  /** The account the page showed. */
  accountId: z.string(),
  decision: z.enum(["allow", "deny"]),
})
export type ConsentDecisionRequest = z.infer<typeof ConsentDecisionRequest>
