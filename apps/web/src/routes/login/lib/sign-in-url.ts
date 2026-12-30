import type { Language } from "@contracts/auth"
import { AUTHORIZE_PATH } from "@domain/consent"
import { withoutSignInError } from "@/routes/login/lib/sign-in-error"

/** Where a provider's sign-in starts; the API creates a new account in `language`, and returns to `returnPath` when it allows it. */
export function getSignInUrl(
  provider: "github" | "google",
  language: Language,
  { pathname, search }: { pathname: string; search: string },
): string {
  const query = new URLSearchParams({ language })

  // Only the consent page has to come back where it was.
  if (pathname === AUTHORIZE_PATH) {
    // An earlier failed attempt's `error` would show its message again after this one.
    query.set("return", withoutSignInError(`${pathname}${search}`))
  }

  return `/api/auth/${provider}?${query}`
}
