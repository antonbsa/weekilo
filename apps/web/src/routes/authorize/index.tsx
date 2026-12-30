import { useEffect } from "react"
import { Link, useLocation } from "react-router"

import type { ConsentDetails } from "@contracts/oauth"
import { ApiError } from "@errors"
import { Button } from "@/components/busy-button"
import { LoadError } from "@/components/load-error"
import { LoadingText } from "@/components/loading-text"
import {
  AuthShell,
  Eyebrow,
  authTitleClass,
  linkClass,
} from "@/components/shell/auth-shell"
import { Card } from "@/components/ui/card"
import { useConsent, useDecideConsent } from "@/hooks/use-consent"
import { useLanguage } from "@/hooks/use-language"
import { useSessionUser } from "@/hooks/use-session-user"
import { formatApiErrorMessage } from "@/lib/error-text"

/** A request the server refuses stays refused, so there is nothing to retry. */
const isInvalidRequest = (error: unknown) =>
  error instanceof ApiError && error.code === "OAUTH_REQUEST_INVALID"

function HomeLink() {
  const { t } = useLanguage()

  return (
    <p className="text-sm">
      <Link className={linkClass} to="/">
        {t("consent.home")}
      </Link>
    </p>
  )
}

function ConsentRequest({ details }: { details: ConsentDetails }) {
  const { language, t } = useLanguage()
  const user = useSessionUser().data
  const { data, error, isPending, mutate, variables } = useDecideConsent()
  // Stays busy after the answer: the browser is leaving for the client.
  const isAnswering = isPending || data !== undefined

  useEffect(() => {
    if (data) window.location.assign(data.redirectTo)
  }, [data])

  function answer(decision: "allow" | "deny") {
    if (user) {
      mutate({ accountId: user.id, decision, handle: details.handle })
    }
  }

  return (
    <>
      <p className="text-base text-muted-foreground">{t("consent.intro")}</p>

      <Card className="grid gap-2 py-4 text-base">
        <p className="text-xl font-semibold break-words">
          <bdi>{details.clientName ?? t("consent.unnamed")}</bdi>
        </p>
        <p className="text-sm break-all text-muted-foreground">
          {details.verifiedDomain
            ? t("consent.verified", { domain: details.verifiedDomain })
            : t("consent.unverified")}
        </p>
        <p className="break-all">
          {t("consent.host", { host: details.redirectHost })}
        </p>
      </Card>

      <div className="grid gap-1">
        <p className="text-base">{t("consent.access")}</p>
        <p className="text-sm text-muted-foreground">{t("consent.writes")}</p>
      </div>

      {details.isLoopback ? (
        <p className="rounded-md bg-warning-muted px-4 py-3 text-base text-warning">
          {t("consent.loopback")}
        </p>
      ) : null}

      {user ? (
        <p className="text-sm break-all text-muted-foreground">
          {t("consent.account", { account: user.email ?? user.displayName })}
        </p>
      ) : null}

      <div className="mt-2 grid gap-2">
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {formatApiErrorMessage(language, error)}
          </p>
        ) : null}
        <Button
          busy={isAnswering && variables?.decision === "allow"}
          busyLabel={t("consent.allowing")}
          disabled={isAnswering}
          onClick={() => answer("allow")}
          type="button"
        >
          {t("consent.allow")}
        </Button>
        <Button
          busy={isAnswering && variables?.decision === "deny"}
          busyLabel={t("consent.denying")}
          disabled={isAnswering}
          onClick={() => answer("deny")}
          type="button"
          variant="secondary"
        >
          {t("consent.deny")}
        </Button>
      </div>
    </>
  )
}

/** The page a connecting app opens: who is asking, where the access goes, and the answer. */
export function AuthorizeScreen() {
  const { search } = useLocation()
  const { language, t } = useLanguage()
  const { data, error, refetch } = useConsent(search)
  const redirectTo = data && "redirectTo" in data ? data.redirectTo : null

  useEffect(() => {
    // The server sends a request the client has to fix straight back to it.
    if (redirectTo) window.location.assign(redirectTo)
  }, [redirectTo])

  function content() {
    if (data && "handle" in data) {
      return <ConsentRequest details={data} />
    }

    if (isInvalidRequest(error)) {
      return (
        <p className="text-base" role="alert">
          {formatApiErrorMessage(language, error)}
        </p>
      )
    }

    if (error) {
      return (
        <LoadError
          message={formatApiErrorMessage(language, error)}
          onRetry={() => refetch()}
        />
      )
    }

    return (
      <p className="text-base text-muted-foreground">
        <LoadingText>{t("common.loading")}</LoadingText>
      </p>
    )
  }

  return (
    <AuthShell>
      <section className="grid gap-4" aria-labelledby="consent-title">
        <Eyebrow />
        <h1 className={authTitleClass} id="consent-title">
          {t("consent.title")}
        </h1>
        {content()}
        <HomeLink />
      </section>
    </AuthShell>
  )
}
