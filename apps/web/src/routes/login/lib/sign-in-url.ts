import type { Language } from "@contracts/auth"
import { AUTHORIZE_PATH } from "@domain/consent"

/** Where a provider's sign-in starts; the API creates a new account in `language`, and returns to `returnPath` when it allows it. */
export function getSignInUrl(
  provider: "github" | "google",
  language: Language,
  { pathname, search }: { pathname: string; search: string },
): string {
  const query = new URLSearchParams({ language })

  // Only the consent page has to come back where it was.
  if (pathname === AUTHORIZE_PATH) query.set("return", `${pathname}${search}`)

  return `/api/auth/${provider}?${query}`
}
