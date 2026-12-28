import * as z from "zod"

/**
 * Body of `POST /api/client-errors`: where the web app broke, and nothing of the person it broke for.
 * Each pattern admits only code positions and screen names, so no message, date or value fits in a log.
 */
export const ClientErrorReport = z.strictObject({
  /** `crash`: a screen failed to render. `uncaught`: no code handled it. `sync`: queued changes could not be read or sent. */
  kind: z.enum(["crash", "uncaught", "sync"]),
  /** The error's class, such as `TypeError`. */
  name: z.string().regex(/^[A-Za-z]{1,40}$/),
  /** The screen's address, without its query. */
  path: z.string().regex(/^\/[a-z/-]{0,60}$/),
  /** The innermost calls first, as `<built file>:<line>:<column>`; the hash in the file name says which build. */
  frames: z.array(z.string().regex(/^[\w-]{1,60}\.js:\d{1,7}:\d{1,7}$/)).max(5),
})
export type ClientErrorReport = z.infer<typeof ClientErrorReport>
