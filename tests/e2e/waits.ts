import type { Locator, Page } from "@playwright/test"

/** Waits for the running animations of `target` and everything inside it, plus the frame that handles their end. */
export const animationsEnd = (target: Locator) =>
  target.evaluate(async (element) => {
    const frame = () => new Promise(requestAnimationFrame)

    // A transition set up by the last render starts with the next frame.
    await frame()
    await Promise.allSettled(
      element
        .getAnimations({ subtree: true })
        // A loading pulse never ends.
        .filter(({ effect }) => effect?.getTiming().iterations !== Infinity)
        .map(({ finished }) => finished),
    )
    await frame()
  })

/** Waits until the loaded data is on the device, which the app writes at most once a second. */
export const cacheStored = (page: Page) => page.waitForTimeout(1500)

/** Lets real time pass where time is the subject: a held finger, or a chance for something wrong to happen. To wait for something to appear, `expect` polls for it. */
export const letTimePass = (page: Page, ms: number) => page.waitForTimeout(ms)
