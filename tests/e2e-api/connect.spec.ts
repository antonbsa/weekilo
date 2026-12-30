import { createHash, randomBytes } from "node:crypto"

import { expect, signInFreshUser, test } from "./fixtures"

const CALLBACK = "https://client.example/callback"

// Only the real Worker proves the consent cookie survives on http and the assets blocks route these paths.
test("an app connects through the consent page, reads, sets the goal and is revoked", async ({
  baseURL,
  context,
  page,
}) => {
  const resource = `${baseURL}/mcp`

  await signInFreshUser(context, [{ date: "2026-06-09", weightKg: 72.5 }])

  const metadata = await context.request.get(
    "/.well-known/oauth-protected-resource/mcp",
  )
  expect(await metadata.json()).toMatchObject({ resource })

  const registration = await context.request.post("/oauth/register", {
    data: {
      client_name: "Test client",
      redirect_uris: [CALLBACK],
      token_endpoint_auth_method: "none",
    },
  })
  const { client_id: clientId } = (await registration.json()) as {
    client_id: string
  }
  const verifier = randomBytes(32).toString("base64url")
  const query = new URLSearchParams({
    client_id: clientId,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    redirect_uri: CALLBACK,
    resource,
    response_type: "code",
    state: "client-state",
  })

  await page.route(`${CALLBACK}**`, (route) =>
    route.fulfill({ body: "Back in the client", contentType: "text/plain" }),
  )
  const consentPage = await page.goto(`/authorize?${query}`)

  expect(consentPage?.headers()["x-frame-options"]).toBe("DENY")
  await expect(page.getByText("Test client")).toBeVisible()
  await page.getByRole("button", { exact: true, name: "Permitir" }).click()
  await expect(page.getByText("Back in the client")).toBeVisible()

  const exchange = await context.request.post("/oauth/token", {
    form: {
      client_id: clientId,
      code: new URL(page.url()).searchParams.get("code") ?? "",
      code_verifier: verifier,
      grant_type: "authorization_code",
      redirect_uri: CALLBACK,
    },
  })
  const { access_token: accessToken } = (await exchange.json()) as {
    access_token: string
  }
  const callTool = (name: string, args: object = {}) =>
    context.request.post("/mcp", {
      data: {
        id: 1,
        jsonrpc: "2.0",
        method: "tools/call",
        params: { arguments: args, name },
      },
      headers: {
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${accessToken}`,
      },
    })

  expect(await (await callTool("list_measurements")).text()).toContain(
    "2026-06-09",
  )

  await callTool("save_goal", {
    intent: "new",
    targetWeightKg: 68,
    type: "lose",
  })
  await page.goto("/settings")
  await expect(page.getByRole("button", { name: /^Meta/ })).toContainText(
    "Perder · 68,0 kg",
  )

  await page.getByRole("link", { name: /^Agentes de IA/ }).click()

  const apps = page.getByRole("region", { name: "Apps conectados" })

  await apps.getByRole("button", { name: /^Revogar Test client/ }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Revogar" })
    .click()
  await expect(apps.getByText("Nenhum app conectado.")).toBeVisible()
  expect((await callTool("list_measurements")).status()).toBe(401)
})
