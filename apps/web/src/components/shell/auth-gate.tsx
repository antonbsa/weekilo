import { Outlet } from "react-router"

import { LoadingText } from "@/components/loading-text"
import { useLanguage } from "@/hooks/use-language"
import { useOutboxSync } from "@/hooks/use-outbox-sync"
import { useResetCacheWhenSignedOut, useSession } from "@/hooks/use-session"
import { LoginScreen } from "@/routes/login"
import { NoConnectionScreen } from "@/routes/no-connection"

/** Sends the queued changes while the app is open and signed in. */
function OutboxSync() {
  useOutboxSync()

  return null
}

export function AuthGate() {
  const { retry, status } = useSession()
  const { t } = useLanguage()

  useResetCacheWhenSignedOut(status)

  if (status === "checking") {
    return (
      <main className="grid flex-1 place-items-center text-muted-foreground">
        <p>
          <LoadingText>{t("common.loading")}</LoadingText>
        </p>
      </main>
    )
  }

  if (status === "offline") {
    return <NoConnectionScreen onRetry={retry} />
  }

  return status === "authenticated" ? (
    <>
      <OutboxSync />
      <Outlet />
    </>
  ) : (
    <LoginScreen />
  )
}
