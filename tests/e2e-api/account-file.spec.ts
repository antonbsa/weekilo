import { readFile } from "node:fs/promises"

import { expect, signInFreshUser, test } from "./fixtures"

test("a file exported from one account restores into another", async ({
  context,
  page,
}) => {
  await signInFreshUser(context, [
    { date: "2026-06-01", notes: "Água fria", weightKg: 80.3 },
    { date: "2026-06-02", weightKg: 80.1 },
  ])
  await context.request.put("/api/goal", {
    data: {
      intent: "new",
      startDate: "2026-06-02",
      targetWeightKg: 75,
      type: "lose",
    },
  })
  for (const [id, amountMl] of [
    ["first", 400],
    ["second", 300],
  ] as const) {
    await context.request.put(`/api/water/logs/${id}`, {
      data: { amountMl, loggedAt: new Date().toISOString() },
    })
  }

  await page.goto("/settings/data")

  const downloadPromise = page.waitForEvent("download")

  await page.getByRole("button", { name: "Exportar JSON" }).click()

  const path = await (await downloadPromise).path()
  const exported = JSON.parse(await readFile(path, "utf8"))

  expect(exported.water).toMatchObject([{ totalMl: 700 }])

  await signInFreshUser(context)
  await page.goto("/settings/data")
  await page.locator('input[type="file"][accept*="json"]').setInputFiles(path)
  await page
    .getByRole("dialog", { name: "Importar JSON" })
    .getByRole("button", { name: "Importar", exact: true })
    .click()

  await expect(
    page.locator('[data-slot="toast-region"]').getByRole("status"),
  ).toHaveText("Importado: 2 dias, 1 meta, 1 dia de água")

  const restored = await (await context.request.get("/api/export/json")).json()

  expect({ ...restored, exportedAt: exported.exportedAt }).toEqual(exported)
})
