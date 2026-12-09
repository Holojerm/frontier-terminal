import type { Page } from '@playwright/test'

/** A color-mode switch or a resize can start CSS transitions, and axe reads
 *  computed colors: mid-transition it would measure a blend of the two themes.
 *  Only transitions are awaited — an infinite animation (a pulse, a spinner)
 *  never finishes and is not what changed. */
export async function settle(page: Page) {
  await page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    await Promise.all(
      document
        .getAnimations()
        .filter((a) => a instanceof CSSTransition)
        .map((a) => a.finished.catch(() => {})),
    )
  })
}
