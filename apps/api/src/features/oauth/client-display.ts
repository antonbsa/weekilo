const MAX_CLIENT_NAME_LENGTH = 80
/** Control and format characters, bidirectional overrides among them, which can disguise a name. */
const INVISIBLE_CHARACTERS = /[\p{Cc}\p{Cf}]/gu

/** The client's self-declared name as safe to show, or null when it gave none. */
export function cleanClientName(name: string, clientId: string): string | null {
  // The library puts the client id where a name is missing.
  if (name === clientId) return null

  const cleaned = [...name.replace(INVISIBLE_CHARACTERS, "").trim()]

  return cleaned.slice(0, MAX_CLIENT_NAME_LENGTH).join("") || null
}
