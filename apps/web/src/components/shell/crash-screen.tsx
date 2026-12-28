import { useEffect } from "react"
import { useRouteError } from "react-router"

import { reportClientError } from "@/api/client-errors"
import { queryPersister } from "@/api/persist"
import { Button } from "@/components/busy-button"
import {
  AuthShell,
  Eyebrow,
  authTitleClass,
} from "@/components/shell/auth-shell"
import { useLanguage } from "@/hooks/use-language"

async function reload() {
  // Stored data can be what broke the screen; offline it stays, since the app can't open without it.
  if (navigator.onLine) {
    await queryPersister.removeClient()
  }

  window.location.reload()
}

/** Takes the place of the app when a screen fails to render. */
export function CrashScreen() {
  const { t } = useLanguage()
  const error = useRouteError()

  useEffect(() => {
    reportClientError("crash", error)
  }, [error])

  return (
    <AuthShell>
      <section className="grid gap-4" aria-labelledby="crash-title">
        <Eyebrow />
        <h1 className={authTitleClass} id="crash-title">
          {t("crash.title")}
        </h1>
        <p className="text-base text-muted-foreground">{t("crash.text")}</p>
        <Button onClick={reload} type="button">
          {t("crash.reload")}
        </Button>
      </section>
    </AuthShell>
  )
}
