import { AUTHORIZE_PATH } from "@domain/consent"

/** Measured as the cookie stores it, percent-encoded: browsers drop a cookie over 4096 bytes, name and attributes included. */
const MAX_ENCODED_LENGTH = 3800

/**
 * The path sign-in may return to, or null. Only the consent page asks for a return, so anything else is refused;
 * the parsed form is what is returned, so no other reading of the input survives.
 */
export function parseReturnPath(
  value: string | undefined,
  origin: string,
): string | null {
  // `//host` and `/\host` are read by browsers as another host.
  if (!value?.startsWith("/") || /^\/[/\\]|\\/.test(value)) return null

  const url = new URL(value, origin)
  const path = `${url.pathname}${url.search}`

  return url.origin === origin &&
    url.pathname === AUTHORIZE_PATH &&
    encodeURIComponent(path).length <= MAX_ENCODED_LENGTH
    ? path
    : null
}
