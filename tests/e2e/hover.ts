import { expect, type Locator } from "@playwright/test"

/** Waits for a hover to reach the styles, and for any transition still running on the element. */
const settle = (target: Locator) =>
  target.evaluate(async (element) => {
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    )
    await Promise.all(element.getAnimations().map(({ finished }) => finished))
  })

/** What a hover may change: a control's fill and border, and the fill drawn behind a row. */
const paintOf = (target: Locator) =>
  target.evaluate((element) => {
    const { backgroundColor, borderColor } = getComputedStyle(element)
    const behind = getComputedStyle(element, "::before").backgroundColor

    return `${backgroundColor} | ${borderColor} | ${behind}`
  })

async function restingPaint(target: Locator) {
  // Cuts the transitions, so a computed style is already the hovered one.
  await target.page().emulateMedia({ reducedMotion: "reduce" })
  await target.page().mouse.move(0, 0)
  await settle(target)

  return paintOf(target)
}

/** Hovers `target` and expects `answering`, the part that repaints, to change. */
export async function expectHoverAnswer(target: Locator, answering = target) {
  const resting = await restingPaint(answering)

  await target.hover()
  await expect.poll(() => paintOf(answering)).not.toBe(resting)
}

export async function expectNoHoverAnswer(target: Locator, answering = target) {
  const resting = await restingPaint(answering)

  await target.hover({ force: true })
  await settle(answering)
  expect(await paintOf(answering)).toBe(resting)
}
