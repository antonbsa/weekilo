/** Whether a screen belongs to Settings: its subscreens, and Goal, whose paths are its own but which a row of Settings opens. */
export function isSettingsScreen(pathname: string): boolean {
  return ["/settings", "/goal"].some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  )
}
