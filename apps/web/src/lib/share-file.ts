/** `blocked` means the browser no longer counts the user's tap, so the same file needs another one. */
export type ShareResult = "blocked" | "closed" | "failed"

/** Whether this browser's share sheet takes a file of this type; some take CSV and refuse JSON. */
export function canShareFile(name: string, type: string): boolean {
  return (
    navigator.canShare?.({ files: [new File([], name, { type })] }) ?? false
  )
}

/** Opens the share sheet; `closed` covers a finished share and one the user cancelled. */
export async function shareFile(file: File): Promise<ShareResult> {
  try {
    // Only the file: iOS shares a title or a text as a second item.
    await navigator.share({ files: [file] })

    return "closed"
  } catch (error) {
    const name = error instanceof Error ? error.name : ""

    if (name === "AbortError") {
      return "closed"
    }

    return name === "NotAllowedError" ? "blocked" : "failed"
  }
}
