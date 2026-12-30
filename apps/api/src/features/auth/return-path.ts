import { AUTHORIZE_PATH } from "@domain/consent"

/** Keeps the flow cookie within the size a browser stores. */
const MAX_RETURN_PATH_LENGTH = 2500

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
    path.length <= MAX_RETURN_PATH_LENGTH
    ? path
    : null
}
