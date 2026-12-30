import type { ApiTokenSummary } from "@contracts/api-tokens"
import type { Language } from "@contracts/auth"
import type { Translate } from "@domain/messages"
import { formatLocalDate } from "@/routes/settings/ai-agents/lib/local-date"

/** The secondary line of a token row: last four characters, creation and last use, as local dates. */
export function formatApiTokenDetails(
  language: Language,
  token: ApiTokenSummary,
  t: Translate,
): string {
  const lastUse = token.lastUsedAt
    ? t("settings.tokens.lastUsed", {
        date: formatLocalDate(language, token.lastUsedAt),
      })
    : t("settings.tokens.neverUsed")

  return t("settings.tokens.details", {
    created: formatLocalDate(language, token.createdAt),
    lastFour: token.lastFour,
    lastUse,
  })
}
