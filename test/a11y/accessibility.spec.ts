// Automated half of DESIGN.md › Accessibility.
//
// `bun run design:check` catches what a regex can see in source (a missing alt,
// a suppressed outline, an icon-only button under the touch floor). It cannot
// see a rendered page, so it cannot check the thing DESIGN.md is most explicit
// about: contrast ratios, in both color modes. That is what this suite is for.
//
// Every public route is scanned in light and dark, because the two resolve to
// different colors through the token layer — a ratio that passes in one can
// fail in the other, and that failure mode is exactly why numbered Tailwind
// scales are a build error.

import type { Result } from 'axe-core'
import { expect, test } from '@playwright/test'

import { scanPage } from '../lib/axe'
import { judge, measurePage, strayRoutes } from '../lib/page-rules'
import { readBaseline, saveRun } from '../lib/page-rules-files'
import { DYNAMIC, ROUTES } from '../lib/routes'
import { settle } from '../lib/settle'

const COLOR_MODES = ['light', 'dark'] as const

const BASELINE = readBaseline()

/** axe's raw output is deeply nested; a failed assertion has to be readable in
 *  CI logs without opening the HTML report. Contrast failures additionally carry
 *  the measured ratio and the two colors — without those numbers the message
 *  says a token is wrong but not by how much, which is the difference between a
 *  one-shade fix and a rethink. */
function format(violations: Result[]): string[] {
  return violations.flatMap((v) =>
    v.nodes.map((node) => {
      const where = node.target.join(' ')
      const contrast = node.any.find((check) => check.id === 'color-contrast')?.data as
        | {
            contrastRatio?: number
            expectedContrastRatio?: string
            fgColor?: string
            bgColor?: string
          }
        | undefined

      const detail = contrast?.contrastRatio
        ? ` (${contrast.contrastRatio}:1, needs ${contrast.expectedContrastRatio}; ${contrast.fgColor} on ${contrast.bgColor})`
        : ''

      return `[${v.impact ?? 'unknown'}] ${v.id}: ${v.help}${detail} → ${where}`
    }),
  )
}

// One page load per route covers both color modes, phone width and the page rules. A fresh
// load per check was 3 loads per route, each in a new context with a cold
// cache, and those loads were most of the suite's runtime. Soft assertions keep
// every check reporting: a light-mode failure does not hide a dark-mode one.
for (const route of ROUTES) {
  test(`${route} passes axe in light and dark mode and fits a phone`, async ({ page }) => {
    // Four checks in one test; /prices alone spends ~10 s per axe pass.
    test.setTimeout(60_000)

    await page.emulateMedia({ colorScheme: COLOR_MODES[0] })
    const response = await page.goto(route)

    // The 404 page is accessible. That is not what this suite is for, and a
    // route that quietly stopped existing — a renamed post, a moved page —
    // would otherwise be scanned green forever while nobody could reach it.
    expect(response?.status(), `${route} did not return 200`).toBe(200)

    // Contrast is measured against rendered pixels, so the webfonts have to
    // have landed before axe runs or it can sample a fallback face.
    await page.waitForLoadState('networkidle')
    await page.evaluate(() => document.fonts.ready)

    for (const mode of COLOR_MODES) {
      await test.step(`axe in ${mode} mode`, async () => {
        // colorMode.preference is `system`, so @nuxtjs/color-mode follows the
        // emulated media query live and toggles the `dark` class on <html>.
        await page.emulateMedia({ colorScheme: mode })
        if (mode === 'dark') await expect(page.locator('html')).toHaveClass(/\bdark\b/)
        else await expect(page.locator('html')).not.toHaveClass(/\bdark\b/)
        await settle(page)

        expect.soft(format(await scanPage(page)), `${route} in ${mode} mode`).toEqual([])
      })
    }

    // axe 4.7+ only flags a duplicate id when ARIA references it, so this
    // checks them all: a panel's id is its #hash link and its heading's
    // aria-labelledby target, and both tabs of a TerminalTabs page stay in the
    // DOM. /alerts shipped two id="alerts" sections that way.
    const duplicates = await page.evaluate(() => {
      const seen = new Map<string, number>()
      for (const el of document.querySelectorAll('[id]'))
        seen.set(el.id, (seen.get(el.id) ?? 0) + 1)
      return [...seen].filter(([, n]) => n > 1).map(([id, n]) => `${id} ×${n}`)
    })
    expect.soft(duplicates, `${route} has duplicate ids`).toEqual([])

    // DESIGN.md › Link targets, Link text, Links out, Length and the 390px half of
    // Width (test/lib/page-rules.ts lists the six rules). Measured on this same load by
    // resizing it, and held to page-rules.baseline.json: today's violations, which may
    // only shrink. The measurement is saved so `bun run rules:baseline` can rewrite that
    // file from this run.
    await test.step('link and length rules', async () => {
      const started = Date.now()
      const measured = await measurePage(page)
      saveRun(ROUTES.indexOf(route), { route, measured, ms: Date.now() - started })
      expect.soft(judge(route, measured, BASELINE[route]), `${route} page rules`).toEqual([])
    })

    // DESIGN.md › Viewport and touch: a page never scrolls sideways. Wide tables
    // scroll in their own box, so the page itself must be exactly the viewport's
    // width. The usual way this breaks is invisible: an absolutely positioned
    // sr-only element inside a table's scroll box, with no positioned ancestor
    // inside the box, escapes the box's clipping and stretches the page.
    await test.step('fits 375px without scrolling sideways', async () => {
      await page.setViewportSize({ width: 375, height: 812 })
      await settle(page)
      const { scrollWidth, clientWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }))
      expect
        .soft(scrollWidth, `${route} is ${scrollWidth}px wide on a ${clientWidth}px screen`)
        .toBe(clientWidth)
    })
  })
}

// A new route starts with no allowance, and a route that left the sweep takes its
// allowance with it.
test('page rules baseline names only swept routes', () => {
  expect(
    strayRoutes(BASELINE, ROUTES),
    'page-rules.baseline.json has entries for routes the sweep does not visit. Delete them.',
  ).toEqual([])
})

// The keyboard path can only be checked in a real browser — `:focus` needs a
// focused document, which jsdom and a background tab both lack. These two are
// the guarantees DESIGN.md makes that nothing else verifies.
test.describe('keyboard', () => {
  test('the skip link is the first tab stop and moves focus to main', async ({ page }) => {
    await page.goto('/')

    await page.keyboard.press('Tab')
    const skip = page.locator('a[href="#main"]')

    // sr-only until focused: it must become genuinely visible, not just present.
    await expect(skip).toBeFocused()
    await expect(skip).toBeVisible()
    const box = await skip.boundingBox()
    expect(box, 'skip link should have a real box once focused').not.toBeNull()
    expect(box!.height, 'skip link is still visually hidden while focused').toBeGreaterThan(10)

    await page.keyboard.press('Enter')
    await expect(page.locator('#main')).toBeFocused()
  })

  test('every focusable control in the header shows a focus ring', async ({ page }) => {
    await page.goto('/')

    const outlines = await page.evaluate(() => {
      const results: { label: string; outlineWidth: string; boxShadow: string }[] = []
      const controls = document.querySelectorAll<HTMLElement>('header a, header button')
      for (const el of controls) {
        el.focus()
        const cs = getComputedStyle(el)
        results.push({
          label: (el.textContent || '').trim().slice(0, 20) || el.getAttribute('aria-label') || '?',
          outlineWidth: cs.outlineWidth,
          boxShadow: cs.boxShadow,
        })
      }
      return results
    })

    expect(outlines.length).toBeGreaterThan(0)
    for (const control of outlines) {
      const hasRing = control.outlineWidth !== '0px' || control.boxShadow !== 'none'
      expect(hasRing, `no focus indicator on "${control.label}"`).toBe(true)
    }
  })
})

// The guard that keeps ROUTES honest.
//
// sitemap.xml is rendered from the `publicPage` declarations on the pages
// themselves, so it is the authoritative answer to "what is public here". If a
// page is public enough to hand to Google, it is public enough to scan for
// contrast and heading order — and the failure this catches is silent: the new
// page simply never gets tested, and nothing anywhere goes red.
//
// One direction only: everything in the sitemap must be scanned. A route may be
// in ROUTES without being in the sitemap (a noindex page is still a page).
test('sitemap coverage: every public page is in ROUTES', async ({ request }) => {
  const response = await request.get('/sitemap.xml')
  expect(response.ok()).toBe(true)

  const xml = await response.text()
  const paths = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => {
    const url = new URL(match[1]!)
    return url.pathname === '/' ? '/' : url.pathname.replace(/\/$/, '')
  })

  expect(paths.length).toBeGreaterThan(0)

  const missing = paths.filter(
    (path) => !ROUTES.includes(path) && !DYNAMIC.some((pattern) => pattern.test(path)),
  )
  expect(
    missing,
    `Public pages missing from the a11y sweep: ${missing.join(', ')}. ` +
      'Add them to ROUTES in test/lib/routes.ts.',
  ).toEqual([])
})
