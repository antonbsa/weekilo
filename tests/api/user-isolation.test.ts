import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { app } from "../../apps/api/src/app"
import { GoalRepository } from "../../apps/api/src/db/repositories/goals"
import { UserRepository } from "../../apps/api/src/db/repositories/users"
import type { WebPushResult } from "../../apps/api/src/features/push/web-push"
import { runDailyReminder } from "../../apps/api/src/features/reminders/daily-reminder"
import { runWaterReminder } from "../../apps/api/src/features/reminders/water-reminder"
import { runWeeklySummary } from "../../apps/api/src/features/reminders/weekly-summary"
import { MAX_API_TOKENS_PER_USER } from "../../domain/api-token"
import { suggestedWaterTargetMl } from "../../domain/water"
import { readBody } from "./contracts"
import { createTestEnv, TEST_ORIGIN } from "./test-env"

/** Ana and Bia each have a record on 2026-06-08; only Bia has one on 2026-06-09. */
function setup() {
  const testEnv = createTestEnv()
  const ana = testEnv.signIn("ana")
  const bia = testEnv.signIn("bia")

  testEnv.insertMeasurement("ana", {
    date: "2026-06-08",
    id: "ana-08",
    weight_kg: 60,
  })
  testEnv.insertMeasurement("bia", {
    date: "2026-06-08",
    id: "bia-08",
    weight_kg: 90,
  })
  testEnv.insertMeasurement("bia", {
    date: "2026-06-09",
    id: "bia-09",
    weight_kg: 91,
  })

  const request = (cookie: string, path: string, init: RequestInit = {}) =>
    app.request(
      path,
      { ...init, headers: { ...init.headers, cookie, origin: TEST_ORIGIN } },
      testEnv.env,
    )

  return { ...testEnv, ana, bia, request }
}

function csvUpload(content: string) {
  const form = new FormData()

  form.append("file", new File([content], "m.csv", { type: "text/csv" }))

  return { body: form, method: "POST" }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-06-10T12:00:00.000Z"))
})

afterEach(() => {
  vi.useRealTimers()
})

describe("per-user data", () => {
  it("lists only the caller's measurements", async () => {
    const { ana, request } = setup()
    const body = await readBody(
      await request(ana, "/api/measurements"),
      "GET /api/measurements",
      200,
    )

    expect(body.items.map((item) => item.id)).toEqual(["ana-08"])
  })

  it("loads the caller's record for a date another user also recorded", async () => {
    const { ana, bia, request } = setup()
    const anaItem = await readBody(
      await request(ana, "/api/measurements/by-date/2026-06-08"),
      "GET /api/measurements/by-date/:date",
      200,
    )

    expect(anaItem).toMatchObject({ item: { id: "ana-08", weightKg: 60 } })
    expect(
      (await request(ana, "/api/measurements/by-date/2026-06-09")).status,
    ).toBe(404)
    expect(
      await readBody(
        await request(bia, "/api/measurements/by-date/2026-06-09"),
        "GET /api/measurements/by-date/:date",
        200,
      ),
    ).toMatchObject({ item: { id: "bia-09" } })
  })

  it("lets both users record the same date, each editing only their own", async () => {
    const { ana, bia, measurementRows, request } = setup()
    const put = (cookie: string, weightKg: number) =>
      request(cookie, "/api/measurements/by-date/2026-06-10", {
        body: JSON.stringify({ weightKg }),
        headers: { "content-type": "application/json" },
        method: "PUT",
      })

    expect((await put(ana, 61)).status).toBe(200)
    expect((await put(bia, 92)).status).toBe(200)
    expect((await put(ana, 62)).status).toBe(200)

    expect(
      measurementRows("ana").map((row) => [row.date, row.weight_kg]),
    ).toEqual([
      ["2026-06-08", 60],
      ["2026-06-10", 62],
    ])
    expect(
      measurementRows("bia").map((row) => [row.date, row.weight_kg]),
    ).toEqual([
      ["2026-06-08", 90],
      ["2026-06-09", 91],
      ["2026-06-10", 92],
    ])
  })

  it("keeps joint pain to the measurement's owner, on the same date too", async () => {
    const { ana, bia, jointPainRows, request } = setup()
    const put = (cookie: string, jointPain: object) =>
      request(cookie, "/api/measurements/by-date/2026-06-08", {
        body: JSON.stringify({ weightKg: 70, jointPain }),
        headers: { "content-type": "application/json" },
        method: "PUT",
      })
    const read = async (cookie: string) =>
      (
        await readBody(
          await request(cookie, "/api/measurements/by-date/2026-06-08"),
          "GET /api/measurements/by-date/:date",
          200,
        )
      ).item.jointPain
    const list = async (cookie: string) =>
      (
        await readBody(
          await request(cookie, "/api/measurements"),
          "GET /api/measurements",
          200,
        )
      ).items.map((item) => item.jointPain)

    await put(ana, { kneeRight: 2, neck: 1 })
    await put(bia, { hipLeft: 5 })
    await put(ana, { kneeRight: 3 })

    expect(await read(ana)).toEqual({ kneeRight: 3 })
    expect(await read(bia)).toEqual({ hipLeft: 5 })
    expect(await list(ana)).toEqual([{ kneeRight: 3 }])
    expect(await list(bia)).toEqual([{}, { hipLeft: 5 }])
    expect(jointPainRows("ana")).toEqual([
      { joint: "kneeRight", level: 3, measurement_id: "ana-08" },
    ])
  })

  it("never deletes another user's measurement", async () => {
    const { ana, bia, measurementRows, request } = setup()
    const response = await request(bia, "/api/measurements/ana-08", {
      method: "DELETE",
    })

    expect(response.status).toBe(404)
    expect(measurementRows("ana")).toHaveLength(1)
    expect(
      (await request(ana, "/api/measurements/ana-08", { method: "DELETE" }))
        .status,
    ).toBe(200)
  })

  it("builds the dashboard, history and trends from the caller's records", async () => {
    const { ana, request } = setup()
    const dashboard = await readBody(
      await request(ana, "/api/dashboard/weekly"),
      "GET /api/dashboard/weekly",
      200,
    )
    const history = await readBody(
      await request(ana, "/api/history/weeks"),
      "GET /api/history/weeks",
      200,
    )
    const trends = await readBody(
      await request(ana, "/api/trends"),
      "GET /api/trends",
      200,
    )

    expect(dashboard.current.recordedDates).toEqual(["2026-06-08"])
    expect(dashboard.current.averages.weightKg).toBe(60)
    expect(
      history.weeks.flatMap((week) => week.measurements.map((m) => m.id)),
    ).toEqual(["ana-08"])
    expect(trends.points.map((point) => point.weightKg)).toEqual([60])
  })

  it("exports only the caller's measurements", async () => {
    const { bia, request } = setup()
    const csv = await (await request(bia, "/api/export/csv")).text()

    expect(csv).toContain("2026-06-09")
    expect(csv).not.toContain("60")
    expect(csv.trim().split("\n")).toHaveLength(3)
  })

  it("exports only the caller's data as JSON", async () => {
    const { ana, env, insertWaterLog, request } = setup()

    insertWaterLog("ana", "2026-06-08", 300)
    insertWaterLog("bia", "2026-06-08", 700)

    for (const [userId, targetWeightKg] of [
      ["ana", 58],
      ["bia", 85],
    ] as const) {
      await new GoalRepository(env.DB, userId).insert({
        type: "lose",
        targetWeightKg,
        toleranceKg: null,
        deadline: null,
        weeklyRateKg: null,
        targetBodyFatPercentage: null,
        targetMusclePercentage: null,
        targetWaistCm: null,
        startWeightKg: 90,
        startBodyFatPercentage: null,
        startMusclePercentage: null,
        startWaistCm: null,
        startDate: "2026-06-08",
      })
    }

    const file = await readBody(
      await request(ana, "/api/export/json"),
      "GET /api/export/json",
      200,
    )

    expect(file.measurements.map((item) => item.weightKg)).toEqual([60])
    expect(file.goals.map((goal) => goal.targetWeightKg)).toEqual([58])
    expect(file.waterLogs.map((log) => log.amountMl)).toEqual([300])
  })

  it("previews and imports into the caller's account only", async () => {
    const { ana, measurementRows, request } = setup()
    const file = "date,weight_kg\n2026-06-08,61\n2026-06-09,62\n"
    const preview = await readBody(
      await request(ana, "/api/import/csv/preview", csvUpload(file)),
      "POST /api/import/csv/preview",
      200,
    )

    // Bia's 2026-06-09 doesn't count as an update for Ana.
    expect(preview).toMatchObject({ counts: { created: 1, updated: 1 } })

    expect(
      (await request(ana, "/api/import/csv", csvUpload(file))).status,
    ).toBe(200)
    expect(
      measurementRows("ana").map((row) => [row.date, row.weight_kg]),
    ).toEqual([
      ["2026-06-08", 61],
      ["2026-06-09", 62],
    ])
    expect(
      measurementRows("bia").map((row) => [row.date, row.weight_kg]),
    ).toEqual([
      ["2026-06-08", 90],
      ["2026-06-09", 91],
    ])
  })

  it("imports a JSON file by the caller's own data only", async () => {
    const { ana, bia, insertJointPain, request } = setup()
    const send = (cookie: string, path: string, body: unknown) =>
      request(cookie, path, {
        body: JSON.stringify(body),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    const exportOf = async (cookie: string) =>
      readBody(
        await request(cookie, "/api/export/json"),
        "GET /api/export/json",
        200,
      )
    const goal = {
      type: "lose",
      targetWeightKg: 55,
      toleranceKg: null,
      deadline: null,
      weeklyRateKg: null,
      targetBodyFatPercentage: null,
      targetMusclePercentage: null,
      targetWaistCm: null,
      startWeightKg: 60,
      startBodyFatPercentage: null,
      startMusclePercentage: null,
      startWaistCm: null,
      startDate: "2026-06-08",
      endDate: null,
    }
    const log = (id: string, amountMl: number) => ({
      id,
      amountMl,
      loggedAt: "2026-06-08T12:00:00.000Z",
      date: "2026-06-08",
      containerName: null,
    })

    insertJointPain("bia-08", "neck", 3)

    const biaFile = await exportOf(bia)

    expect(
      (
        await send(bia, "/api/import/json", {
          ...biaFile,
          goals: [goal],
          waterLogs: [log("shared-id", 1000)],
        })
      ).status,
    ).toBe(200)

    const biaBefore = await exportOf(bia)
    const [anaDay] = (await exportOf(ana)).measurements
    const file = {
      ...biaFile,
      measurements: [
        { ...anaDay, jointPain: { hipLeft: 1 } },
        { ...anaDay, date: "2026-06-09" },
      ],
      goals: [goal],
      waterLogs: [log("shared-id", 200)],
    }

    // Neither Bia's goal, nor her log with the same id, nor her days count for Ana.
    expect(
      await readBody(
        await send(ana, "/api/import/json/preview", file),
        "POST /api/import/json/preview",
        200,
      ),
    ).toMatchObject({
      measurements: { created: 1, replacedDates: ["2026-06-08"] },
      goals: { created: 1, ignored: [] },
      waterLogs: { created: 1, alreadyStored: 0 },
    })
    expect(
      await readBody(
        await send(ana, "/api/import/json", file),
        "POST /api/import/json",
        200,
      ),
    ).toEqual({ measurements: 2, goals: 1, waterLogs: 1 })
    // Bia's 1,000 ml of that day can't cover a removal from Ana's 200 ml.
    expect(
      await readBody(
        await send(ana, "/api/import/json", {
          ...file,
          waterLogs: [log("removal", -900)],
        }),
        "POST /api/import/json",
        200,
      ),
    ).toMatchObject({ waterLogs: 0 })

    expect(await exportOf(ana)).toMatchObject({
      goals: file.goals,
      measurements: file.measurements,
      waterLogs: file.waterLogs,
    })
    expect(await exportOf(bia)).toEqual(biaBefore)
  })

  it("lists and revokes only the caller's API tokens", async () => {
    const { ana, bia, request, sqlite } = setup()
    const create = async (cookie: string, name: string) =>
      await readBody(
        await request(cookie, "/api/tokens", {
          body: JSON.stringify({ name }),
          headers: { "content-type": "application/json" },
          method: "POST",
        }),
        "POST /api/tokens",
        201,
      )
    const listNames = async (cookie: string) =>
      (
        await readBody(
          await request(cookie, "/api/tokens"),
          "GET /api/tokens",
          200,
        )
      ).items.map((item) => item.name)
    const anaToken = await create(ana, "Agente")

    await create(bia, "Planilha")

    expect(await listNames(ana)).toEqual(["Agente"])
    expect(await listNames(bia)).toEqual(["Planilha"])
    expect(
      (
        await request(bia, `/api/tokens/${anaToken.item.id}`, {
          method: "DELETE",
        })
      ).status,
    ).toBe(404)
    expect(sqlite.prepare("SELECT id FROM api_tokens").all()).toHaveLength(2)
  })

  it("deletes only the caller's push subscription", async () => {
    const { ana, bia, request, sqlite } = setup()
    const subscribe = (cookie: string, endpoint: string) =>
      request(cookie, "/api/push-subscriptions", {
        body: JSON.stringify({
          endpoint,
          keys: { auth: "a", p256dh: "p" },
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      })

    await subscribe(ana, "https://fcm.googleapis.com/ana")
    await subscribe(bia, "https://fcm.googleapis.com/bia")
    await request(bia, "/api/push-subscriptions", {
      body: JSON.stringify({ endpoint: "https://fcm.googleapis.com/ana" }),
      headers: { "content-type": "application/json" },
      method: "DELETE",
    })

    expect(
      sqlite
        .prepare("SELECT user_id FROM push_subscriptions ORDER BY user_id")
        .all(),
    ).toEqual([{ user_id: "ana" }, { user_id: "bia" }])
  })

  it("sends the daily reminder to each user's own device only", async () => {
    const { sqlite, env } = setup()
    const send = vi.fn<
      (device: { endpoint: string }, payload: string) => Promise<WebPushResult>
    >(async () => ({ status: "ok" }))

    sqlite.exec("UPDATE users SET reminder_time = '09:00' WHERE id = 'ana'")

    for (const userId of ["ana", "bia"]) {
      sqlite
        .prepare(
          "INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, created_at, daily_reminder) VALUES (?, ?, ?, 'p', 'a', 't', 1)",
        )
        .run(userId, userId, `https://fcm.googleapis.com/${userId}`)
    }

    // 09:00 in São Paulo.
    await runDailyReminder(env, new Date("2026-06-10T12:00:00.000Z"), { send })

    expect(send.mock.calls.map(([device]) => device.endpoint)).toEqual([
      "https://fcm.googleapis.com/ana",
    ])
  })

  it("counts only each user's own water and container in the water reminder", async () => {
    const { sqlite, env } = setup()
    const send = vi.fn<
      (device: { endpoint: string }, payload: string) => Promise<WebPushResult>
    >(async () => ({ status: "ok" }))

    sqlite
      .prepare(
        "UPDATE users SET water_enabled = 1, water_target_ml = 3000, water_stop_time = '21:00', language = 'en'",
      )
      .run()

    for (const userId of ["ana", "bia"]) {
      sqlite
        .prepare(
          "INSERT INTO water_containers (id, user_id, name, capacity_ml, is_default, created_at, updated_at) VALUES (?, ?, ?, 500, 1, 't', 't')",
        )
        .run(`${userId}-bottle`, userId, `${userId} bottle`)
      sqlite
        .prepare(
          "INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, created_at, water_reminder) VALUES (?, ?, ?, 'p', 'a', 't', 1)",
        )
        .run(userId, userId, `https://fcm.googleapis.com/${userId}`)
    }

    sqlite
      .prepare(
        "INSERT INTO water_logs (id, user_id, amount_ml, logged_at, date, created_at) VALUES ('1', 'ana', 3000, '2026-06-10T11:00:00.000Z', '2026-06-10', 't')",
      )
      .run()

    // 09:30 in São Paulo, the run that finds the first check of a day with no logs.
    await runWaterReminder(env, new Date("2026-06-10T12:30:00.000Z"), { send })

    expect(send.mock.calls.map(([device]) => device.endpoint)).toEqual([
      "https://fcm.googleapis.com/bia",
    ])
    expect(JSON.parse(send.mock.calls[0]?.[1] ?? "").body).toContain(
      "× bia bottle)",
    )
  })

  it("summarizes each account's own week and goal", async () => {
    const { sqlite, env } = setup()
    const send = vi.fn<
      (device: { endpoint: string }, payload: string) => Promise<WebPushResult>
    >(async () => ({ status: "ok" }))

    sqlite.exec("DELETE FROM measurements; UPDATE users SET language = 'en'")

    for (const [userId, weightKg, targetKg] of [
      ["ana", 60, 55],
      ["bia", 90, 80],
    ] as const) {
      sqlite
        .prepare(
          "INSERT INTO measurements (id, user_id, date, weight_kg, created_at, updated_at) VALUES (?, ?, '2026-06-03', ?, 't', 't')",
        )
        .run(userId, userId, weightKg)
      sqlite
        .prepare(
          "INSERT INTO goals (id, user_id, type, target_weight_kg, start_weight_kg, start_date, created_at, updated_at) VALUES (?, ?, 'lose', ?, 100, '2026-05-01', 't', 't')",
        )
        .run(userId, userId, targetKg)
      sqlite
        .prepare(
          "INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, created_at, weekly_summary) VALUES (?, ?, ?, 'p', 'a', 't', 1)",
        )
        .run(userId, userId, `https://fcm.googleapis.com/${userId}`)
    }

    // Sunday 20:00 in São Paulo.
    await runWeeklySummary(env, new Date("2026-06-07T23:00:00.000Z"), { send })

    expect(
      send.mock.calls.map(([device, payload]) => [
        device.endpoint,
        JSON.parse(payload).body,
      ]),
    ).toEqual([
      [
        "https://fcm.googleapis.com/ana",
        expect.stringMatching(/60\.0 kg\n5\.0 kg to/),
      ],
      [
        "https://fcm.googleapis.com/bia",
        expect.stringMatching(/90\.0 kg\n10\.0 kg to/),
      ],
    ])
  })

  it("reads, changes and ends only the caller's goal", async () => {
    const { ana, bia, request, sqlite } = setup()
    const putGoal = (cookie: string, targetWeightKg: number) =>
      request(cookie, "/api/goal", {
        body: JSON.stringify({ type: "lose", targetWeightKg }),
        headers: { "content-type": "application/json" },
        method: "PUT",
      })
    const activeTargets = () =>
      sqlite
        .prepare(
          "SELECT user_id, target_weight_kg FROM goals WHERE end_date IS NULL ORDER BY user_id",
        )
        .all()

    expect((await putGoal(ana, 55)).status).toBe(200)
    expect(
      await readBody(await request(bia, "/api/goal"), "GET /api/goal", 200),
    ).toEqual({
      goal: null,
      minStart: { date: "2026-06-08", reason: "first_weight" },
      startReference: {
        weightKg: 90.5,
        bodyFatPercentage: null,
        musclePercentage: null,
        waistCm: null,
      },
    })
    expect(
      await readBody(await request(bia, "/api/goals"), "GET /api/goals", 200),
    ).toEqual({
      items: [],
    })
    expect((await request(bia, "/api/goal", { method: "DELETE" })).status).toBe(
      404,
    )

    // Same day, so each save overwrites its own user's goal in place
    expect((await putGoal(bia, 85)).status).toBe(200)
    expect((await putGoal(ana, 56)).status).toBe(200)
    expect(activeTargets()).toEqual([
      { target_weight_kg: 56, user_id: "ana" },
      { target_weight_kg: 85, user_id: "bia" },
    ])

    expect((await request(ana, "/api/goal", { method: "DELETE" })).status).toBe(
      200,
    )
    expect(activeTargets()).toEqual([{ target_weight_kg: 85, user_id: "bia" }])
  })

  it("serves each token's owner only their own measurements through /mcp", async () => {
    const { ana, bia, env, request } = setup()
    const createToken = async (cookie: string) =>
      readBody(
        await request(cookie, "/api/tokens", {
          body: JSON.stringify({ name: "Agente" }),
          headers: { "content-type": "application/json" },
          method: "POST",
        }),
        "POST /api/tokens",
        201,
      )
    const listWeights = async (token: string) => {
      const response = await app.request(
        "/mcp",
        {
          body: JSON.stringify({
            id: 1,
            jsonrpc: "2.0",
            method: "tools/call",
            params: { arguments: {}, name: "list_measurements" },
          }),
          headers: {
            accept: "application/json, text/event-stream",
            authorization: `Bearer ${token}`,
            "content-type": "application/json",
          },
          method: "POST",
        },
        env,
      )
      const frame = (await response.text())
        .split("\n")
        .find((line) => line.startsWith("data:"))!
      const body = JSON.parse(frame.slice(5)) as {
        result: {
          structuredContent: { items: { date: string; weightKg: number }[] }
        }
      }

      return body.result.structuredContent.items.map((item) => [
        item.date,
        item.weightKg,
      ])
    }
    const anaToken = await createToken(ana)
    const biaToken = await createToken(bia)

    expect(await listWeights(anaToken.token)).toEqual([["2026-06-08", 60]])
    expect(await listWeights(biaToken.token)).toEqual([
      ["2026-06-08", 90],
      ["2026-06-09", 91],
    ])
  })

  it("totals only the token owner's water through the collector", async () => {
    const { ana, bia, env, insertWaterLog, request } = setup()

    insertWaterLog("ana", "2026-06-08", 500)
    insertWaterLog("bia", "2026-06-08", 900)

    for (const [cookie, totalMl] of [
      [ana, 500],
      [bia, 900],
    ] as const) {
      const { token } = await readBody(
        await request(cookie, "/api/tokens", {
          body: JSON.stringify({ name: "Agente" }),
          headers: { "content-type": "application/json" },
          method: "POST",
        }),
        "POST /api/tokens",
        201,
      )
      const response = await app.request(
        "/api/collector/water",
        { headers: { authorization: `Bearer ${token}` } },
        env,
      )

      expect(
        (await readBody(response, "GET /api/collector/water", 200)).items,
      ).toEqual([{ date: "2026-06-08", totalMl }])
    }
  })

  it("keeps water containers and logs apart, even under the same ids", async () => {
    const { ana, bia, request } = setup()
    const send = (
      cookie: string,
      method: string,
      path: string,
      body?: unknown,
    ) =>
      request(cookie, path, {
        body: body === undefined ? undefined : JSON.stringify(body),
        headers: { "content-type": "application/json" },
        method,
      })
    const log = { amountMl: 500, loggedAt: "2026-06-10T11:00:00.000Z" }

    await send(ana, "PATCH", "/api/me", { waterEnabled: true })
    await send(ana, "PUT", "/api/water/logs/same-id", log)

    const biaToday = async () =>
      readBody(
        await request(bia, "/api/water/today"),
        "GET /api/water/today",
        200,
      )
    const biaContainers = await readBody(
      await request(bia, "/api/water/containers"),
      "GET /api/water/containers",
      200,
    )

    expect(biaContainers.items).toEqual([])
    expect((await biaToday()).logs).toEqual([])

    // Ana's 500 ml are not Bia's to remove from.
    const removal = await readBody(
      await send(bia, "PUT", "/api/water/logs/removal", {
        ...log,
        amountMl: -100,
      }),
      "PUT /api/water/logs/:id",
      400,
    )

    expect(removal.code).toBe("WATER_TOTAL_BELOW_ZERO")

    // Nor do they make room to delete a drink Bia already removed from.
    await send(bia, "PUT", "/api/water/logs/drink", { ...log, amountMl: 300 })
    await send(bia, "PUT", "/api/water/logs/undone", { ...log, amountMl: -300 })
    expect((await send(bia, "DELETE", "/api/water/logs/drink")).status).toBe(
      400,
    )
    await send(bia, "DELETE", "/api/water/logs/undone")
    await send(bia, "DELETE", "/api/water/logs/drink")

    // The same id is Bia's own log, and deleting hers leaves Ana's.
    const biaLog = await readBody(
      await send(bia, "PUT", "/api/water/logs/same-id", {
        ...log,
        amountMl: 200,
      }),
      "PUT /api/water/logs/:id",
      200,
    )

    expect(biaLog.log.amountMl).toBe(200)
    expect((await send(bia, "DELETE", "/api/water/logs/same-id")).status).toBe(
      200,
    )

    const anaToday = await readBody(
      await request(ana, "/api/water/today"),
      "GET /api/water/today",
      200,
    )

    expect(anaToday.totalMl).toBe(500)
    expect((await biaToday()).totalMl).toBe(0)
  })

  it("bounds a goal's start by the caller's own first record and closed goals", async () => {
    const { ana, insertMeasurement, request, sqlite } = setup()
    const minStart = async () =>
      (await readBody(await request(ana, "/api/goal"), "GET /api/goal", 200))
        .minStart

    insertMeasurement("bia", { date: "2026-06-01", weight_kg: 90 })
    sqlite.exec(
      "INSERT INTO goals (id, user_id, type, target_weight_kg, start_weight_kg, start_date, end_date, created_at, updated_at) VALUES ('bia-closed', 'bia', 'lose', 80, 90, '2026-06-01', '2026-06-09', 't', 't')",
    )

    expect(await minStart()).toEqual({
      date: "2026-06-08",
      reason: "first_weight",
    })
  })

  it("changes no goal through another user's repository, even with its id", async () => {
    const { ana, env, request, sqlite } = setup()
    const goalRows = () => sqlite.prepare("SELECT * FROM goals").all()

    await request(ana, "/api/goal", {
      body: JSON.stringify({ type: "lose", targetWeightKg: 55 }),
      headers: { "content-type": "application/json" },
      method: "PUT",
    })

    const [goal] = await new GoalRepository(env.DB, "ana").list()
    const before = goalRows()
    const biaGoals = new GoalRepository(env.DB, "bia")

    await biaGoals.overwrite(goal.id, { ...goal, targetWeightKg: 70 })

    expect(await biaGoals.end(goal.id, "2026-06-10")).toBe(false)
    expect(await biaGoals.delete(goal.id)).toBe(false)
    expect(goalRows()).toEqual(before)
  })

  it("sets Water up from the caller's own weight and containers", async () => {
    const { ana, bia, request } = setup()
    const enableWater = async (cookie: string) =>
      (
        await readBody(
          await request(cookie, "/api/me", {
            body: JSON.stringify({ waterEnabled: true }),
            headers: { "content-type": "application/json" },
            method: "PATCH",
          }),
          "PATCH /api/me",
          200,
        )
      ).user.waterTargetMl
    const countContainers = async (cookie: string) =>
      (
        await readBody(
          await request(cookie, "/api/water/containers"),
          "GET /api/water/containers",
          200,
        )
      ).items.length

    expect(await enableWater(ana)).toBe(suggestedWaterTargetMl(60))
    expect(await enableWater(bia)).toBe(suggestedWaterTargetMl(91))
    expect(await countContainers(bia)).toBe(await countContainers(ana))
    expect(await countContainers(bia)).toBeGreaterThan(0)
  })

  it("moves only the caller's default container", async () => {
    const { ana, request, sqlite } = setup()
    const defaults = () =>
      sqlite
        .prepare(
          "SELECT id FROM water_containers WHERE is_default = 1 ORDER BY id",
        )
        .all()
        .map((row) => row.id)

    for (const userId of ["ana", "bia"]) {
      for (const [name, isDefault] of [
        ["bottle", 1],
        ["cup", 0],
      ] as const) {
        sqlite
          .prepare(
            "INSERT INTO water_containers (id, user_id, name, capacity_ml, is_default, created_at, updated_at) VALUES (?, ?, ?, 500, ?, 't', 't')",
          )
          .run(`${userId}-${name}`, userId, name, isDefault)
      }
    }

    const setDefault = (id: string) =>
      request(ana, `/api/water/containers/${id}/default`, { method: "PUT" })

    expect((await setDefault("ana-cup")).status).toBe(200)
    expect((await setDefault("bia-cup")).status).toBe(404)
    expect(defaults()).toEqual(["ana-cup", "bia-bottle"])
  })

  it("applies the token limit and the unique name to each account alone", async () => {
    const { ana, bia, request } = setup()
    const create = async (cookie: string, name: string) => {
      const response = await request(cookie, "/api/tokens", {
        body: JSON.stringify({ name }),
        headers: { "content-type": "application/json" },
        method: "POST",
      })

      return response.status === 201
        ? "created"
        : (await readBody(response, "POST /api/tokens", 400)).code
    }

    for (let index = 1; index <= MAX_API_TOKENS_PER_USER; index++) {
      expect(await create(ana, `token ${index}`)).toBe("created")
    }

    expect(await create(bia, "token 1")).toBe("created")
    expect(await create(bia, "token 1")).toBe("DUPLICATE_API_TOKEN_NAME")
  })

  it("reads, updates, signs in and deletes one account without touching the other", async () => {
    const { ana, env, request, sqlite } = setup()
    const users = new UserRepository(env.DB)
    const profile = (name: string) => ({
      provider: "github",
      providerUserId: "1",
      displayName: name,
      email: "ana@example.com",
    })
    const bia = () =>
      sqlite.prepare("SELECT * FROM users WHERE id = 'bia'").get()
    const before = bia()

    sqlite.exec(
      "INSERT INTO user_identities (provider, provider_user_id, user_id, email, created_at) VALUES ('google', '1', 'ana', 'ana@example.com', 't')",
    )

    await request(ana, "/api/me", {
      body: JSON.stringify({ heightCm: 171 }),
      headers: { "content-type": "application/json" },
      method: "PATCH",
    })
    // The first sign-in links the identity by email, the second finds it.
    expect((await users.upsertFromProfile(profile("Linked"), "en")).id).toBe(
      "ana",
    )
    expect((await users.upsertFromProfile(profile("Known"), "en")).id).toBe(
      "ana",
    )
    expect(bia()).toEqual(before)
    expect((await users.getById("bia"))?.displayName).toBe("bia")

    await users.delete("ana")

    expect(sqlite.prepare("SELECT id FROM users").all()).toEqual([
      { id: "bia" },
    ])
  })
})
