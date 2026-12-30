import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { Goal } from "../../contracts/goals"
import { readBody } from "./contracts"
import { createOAuthClient, OAUTH_ORIGIN } from "./oauth-client"
import { createTestEnv } from "./test-env"

const TODAY = "2026-06-10"

type ToolResult = {
  content: { text: string }[]
  isError?: boolean
  structuredContent?: {
    endDate?: string | null
    goal?: Goal
    previousGoal: Goal | null
  }
}

type Tool = {
  annotations: Record<string, boolean>
  description: string
  inputSchema: { required?: string[]; properties: Record<string, unknown> }
  name: string
}

/** Ana and Bia weigh 80 kg since May; each has a session, and Ana a connected app. */
async function setup() {
  const testEnv = createTestEnv()
  const client = createOAuthClient(testEnv)

  for (const user of ["ana", "bia"]) {
    testEnv.createUser(user)
    testEnv.insertMeasurement(user, {
      body_fat_percentage: 25,
      date: "2026-05-01",
      waist_cm: 90,
      weight_kg: 80,
    })
  }

  const ana = testEnv.createSession("ana")
  const bia = testEnv.createSession("bia")
  const { access_token: app } = await client.connect(
    "ana",
    ana,
    await client.register(),
  )

  const rpc = async <T>(token: string, method: string, params: unknown) => {
    const text = await (await client.mcp(token, method, params)).text()
    const data = text.startsWith("{")
      ? text
      : text
          .split("\n")
          .find((line) => line.startsWith("data:"))!
          .slice(5)

    return JSON.parse(data) as { error?: { message: string }; result: T }
  }
  const call = async (name: string, args: object = {}) =>
    (await rpc<ToolResult>(app, "tools/call", { arguments: args, name })).result
  const save = (args: object) => call("save_goal", args)
  const listTools = async (token: string) =>
    (await rpc<{ tools: Tool[] }>(token, "tools/list", {})).result.tools

  const sendAs = (
    cookie: string,
    method: string,
    path: string,
    body?: object,
  ) =>
    client.send(path, {
      body: body && JSON.stringify(body),
      headers: {
        "content-type": "application/json",
        cookie,
        origin: OAUTH_ORIGIN,
      },
      method,
    })
  const putGoal = (cookie: string, body: object) =>
    sendAs(cookie, "PUT", "/api/goal", body)
  const activeGoal = async (cookie: string) =>
    (
      await readBody(
        await sendAs(cookie, "GET", "/api/goal"),
        "GET /api/goal",
        200,
      )
    ).goal
  const history = async (cookie: string) =>
    (
      await readBody(
        await sendAs(cookie, "GET", "/api/goals"),
        "GET /api/goals",
        200,
      )
    ).items
  const createToken = async () =>
    (
      await readBody(
        await sendAs(ana, "POST", "/api/tokens", { name: "Script" }),
        "POST /api/tokens",
        201,
      )
    ).token

  return {
    ...testEnv,
    activeGoal,
    ana,
    app,
    bia,
    call,
    createToken,
    history,
    listTools,
    putGoal,
    rpc,
    save,
  }
}

type Setup = Awaited<ReturnType<typeof setup>>

/** A goal set in the app that started on 2026-05-20, with a deadline and a waist target. */
async function setGoalInApp({ activeGoal, ana, putGoal }: Setup) {
  const response = await putGoal(ana, {
    deadline: "2026-12-01",
    intent: "new",
    startDate: "2026-05-20",
    targetWaistCm: 85,
    targetWeightKg: 75,
    type: "lose",
  })

  expect(response.status).toBe(200)

  return (await activeGoal(ana))!
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date(`${TODAY}T12:00:00.000Z`))
})

afterEach(() => {
  vi.useRealTimers()
})

describe("who gets the goal tools", () => {
  it("offers them to a connected app, marked as destructive writes", async () => {
    const { app, listTools } = await setup()
    const tools = await listTools(app)
    const [save, end] = ["save_goal", "end_goal"].map(
      (name) => tools.find((tool) => tool.name === name)!,
    )

    for (const tool of [save, end]) {
      expect(tool.annotations).toMatchObject({
        destructiveHint: true,
        readOnlyHint: false,
      })
    }

    expect(save.inputSchema.required).toEqual(["intent"])
    expect(save.description).toMatch(/ask the user/i)
    expect(tools.map(({ name }) => name)).toContain("list_goals")
  })

  it("hides them from a personal token, which can't call them either", async () => {
    const env = await setup()
    const goal = await setGoalInApp(env)
    const token = await env.createToken()

    expect((await env.listTools(token)).map(({ name }) => name)).toEqual([
      "list_measurements",
      "list_goals",
      "list_water_totals",
    ])

    for (const [name, args] of [
      ["save_goal", { intent: "adjust", targetWeightKg: 70 }],
      ["end_goal", {}],
    ] as const) {
      const refused = await env.rpc(token, "tools/call", {
        arguments: args,
        name,
      })

      expect(refused.error?.message).toBe(`Tool ${name} not found`)
    }

    expect(await env.history(env.ana)).toEqual([goal])
  })
})

describe("save_goal adjusting the goal", () => {
  it("changes only the values sent, and the app shows the result", async () => {
    const env = await setup()
    const before = await setGoalInApp(env)
    const result = await env.save({ intent: "adjust", targetWeightKg: 74 })
    const expected = { ...before, targetWeightKg: 74 }

    expect(result.isError).toBeUndefined()
    expect(result.structuredContent).toEqual({
      goal: expected,
      previousGoal: before,
    })
    expect(JSON.parse(result.content[0].text)).toEqual(result.structuredContent)
    expect(await env.activeGoal(env.ana)).toEqual(expected)
    expect(await env.history(env.ana)).toEqual([expected])
  })

  it.each([
    {
      targetBodyFatPercentage: 20,
      targetMusclePercentage: 45,
      targetWaistCm: 85,
      targetWeightKg: 75,
      type: "lose",
      weeklyRateKg: 0.5,
    },
    { targetWeightKg: 80, toleranceKg: 1.5, type: "maintain" },
  ])("keeps every value left out: %o", async (values) => {
    const env = await setup()

    env.sqlite.prepare("UPDATE measurements SET muscle_percentage = 40").run()
    expect(
      (await env.putGoal(env.ana, { ...values, intent: "new" })).status,
    ).toBe(200)

    const before = await env.activeGoal(env.ana)
    const result = await env.save({ intent: "adjust", targetWeightKg: 79 })

    expect(before).toMatchObject(values)
    expect(result.structuredContent?.goal).toEqual({
      ...before,
      targetWeightKg: 79,
    })
  })

  it("clears the values sent as null", async () => {
    const env = await setup()
    const before = await setGoalInApp(env)
    const result = await env.save({
      deadline: null,
      intent: "adjust",
      targetWaistCm: null,
      weeklyRateKg: 0.5,
    })

    expect(result.structuredContent?.goal).toEqual({
      ...before,
      deadline: null,
      targetWaistCm: null,
      weeklyRateKg: 0.5,
    })
  })

  it("is refused with no active goal, saying how to start one", async () => {
    const env = await setup()
    const result = await env.save({
      intent: "adjust",
      targetWeightKg: 75,
      type: "lose",
    })

    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain("There is no active goal.")
    expect(result.content[0].text).toContain('intent "new"')
    expect(await env.history(env.ana)).toEqual([])
  })
})

describe("save_goal starting a new one", () => {
  it("starts it today and keeps the previous one, ended yesterday", async () => {
    const env = await setup()
    const before = await setGoalInApp(env)
    const result = await env.save({
      intent: "new",
      targetWeightKg: 78,
      type: "lose",
    })
    const goal = result.structuredContent?.goal

    // Nothing carries over from the goal it ends.
    expect(goal).toMatchObject({
      deadline: null,
      endDate: null,
      startDate: TODAY,
      startWeightKg: 80,
      targetWaistCm: null,
      targetWeightKg: 78,
    })
    expect(result.structuredContent?.previousGoal).toEqual(before)
    expect(await env.history(env.ana)).toEqual([
      { ...before, endDate: "2026-06-09" },
      goal,
    ])
  })

  it("replaces a goal that also started today", async () => {
    const env = await setup()
    const first = await env.save({
      intent: "new",
      targetWeightKg: 78,
      type: "lose",
    })
    const second = await env.save({
      intent: "new",
      targetWeightKg: 85,
      type: "gain",
    })

    expect(first.structuredContent?.previousGoal).toBeNull()
    expect(second.structuredContent?.previousGoal).toEqual(
      first.structuredContent?.goal,
    )
    expect(await env.history(env.ana)).toEqual([second.structuredContent?.goal])
  })

  it("starts on the user's own day, not the server's", async () => {
    const env = await setup()

    env.sqlite
      .prepare("UPDATE users SET time_zone = 'Pacific/Kiritimati'")
      .run()

    const result = await env.save({
      intent: "new",
      targetWeightKg: 78,
      type: "lose",
    })

    expect(result.structuredContent?.goal?.startDate).toBe("2026-06-11")
  })
})

describe("save_goal refusals", () => {
  it.each([{}, { intent: "replace" }])(
    "refuses a save that doesn't say which it is: %o",
    async (choice) => {
      const env = await setup()
      const before = await setGoalInApp(env)
      const result = await env.save({ ...choice, targetWeightKg: 74 })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toContain(
        'Set intent to "adjust" to change the active goal or "new" to start another one. Ask the user if it isn\'t clear.',
      )
      expect(await env.history(env.ana)).toEqual([before])
    },
  )

  it("refuses a start date instead of ignoring it", async () => {
    const env = await setup()
    const before = await setGoalInApp(env)
    const result = await env.save({ intent: "adjust", startDate: "2026-06-01" })

    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain("startDate")
    expect(await env.history(env.ana)).toEqual([before])
  })

  it.each([
    ["a missing value", { targetWeightKg: 70 }],
    ["a value out of range", { targetWeightKg: 5, type: "lose" }],
    [
      "a target the start weight rules out",
      { targetWeightKg: 90, type: "lose" },
    ],
  ])("refuses %s with the app's reason", async (_, values) => {
    const env = await setup()
    const before = await setGoalInApp(env)
    const body = { ...values, intent: "new" }
    const inApp = await readBody(
      await env.putGoal(env.ana, body),
      "PUT /api/goal",
      400,
    )
    const result = await env.save(body)

    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain(inApp.message)
    expect(await env.history(env.ana)).toEqual([before])
  })

  it("checks an adjustment together with the values it keeps", async () => {
    const env = await setup()
    const before = await setGoalInApp(env)
    const result = await env.save({ intent: "adjust", weeklyRateKg: 0.5 })

    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain(
      "Choose a deadline or a weekly rate, not both.",
    )
    expect(await env.history(env.ana)).toEqual([before])
  })
})

describe("end_goal", () => {
  it("ends the goal yesterday and answers with it", async () => {
    const env = await setup()
    const before = await setGoalInApp(env)
    const result = await env.call("end_goal")

    expect(result.structuredContent).toEqual({
      endDate: "2026-06-09",
      previousGoal: before,
    })
    expect(await env.activeGoal(env.ana)).toBeNull()
    expect(await env.history(env.ana)).toEqual([
      { ...before, endDate: "2026-06-09" },
    ])
  })

  it("removes a goal that started today", async () => {
    const env = await setup()
    const { structuredContent } = await env.save({
      intent: "new",
      targetWeightKg: 78,
      type: "lose",
    })
    const result = await env.call("end_goal")

    expect(result.structuredContent).toEqual({
      endDate: null,
      previousGoal: structuredContent?.goal,
    })
    expect(await env.history(env.ana)).toEqual([])
  })

  it("is refused with no active goal", async () => {
    const { call } = await setup()
    const result = await call("end_goal")

    expect(result.isError).toBe(true)
    expect(result.content[0].text).toBe(
      "There is no active goal. There is nothing to end.",
    )
  })
})

it("never touches another account's goal", async () => {
  const env = await setup()

  await env.putGoal(env.bia, {
    intent: "new",
    startDate: "2026-05-20",
    targetWeightKg: 70,
    type: "lose",
  })

  const bias = await env.history(env.bia)

  expect(bias).toHaveLength(1)
  expect((await env.call("end_goal")).isError).toBe(true)
  expect(
    (await env.save({ intent: "adjust", targetWeightKg: 60 })).isError,
  ).toBe(true)

  const saved = await env.save({
    intent: "new",
    targetWeightKg: 78,
    type: "lose",
  })

  expect(saved.structuredContent?.previousGoal).toBeNull()
  await env.call("end_goal")
  expect(await env.history(env.bia)).toEqual(bias)
})
