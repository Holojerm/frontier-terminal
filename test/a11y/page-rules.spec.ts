// What N2 (data first) counts, measured on a page built for the purpose: the judging is
// unit-tested in test/page-rules.test.ts, but which elements are data is decided in the
// browser (test/lib/page-rules.ts › collect), so it is pinned here.

import { expect, test, type Page } from '@playwright/test'

import { PHONE, measurePage } from '../lib/page-rules'

/** A page whose first block is `lead` px of prose, then `body`. */
async function build(page: Page, body: string, lead = PHONE.height * 2) {
  await page.setContent(`<main><h1>Title</h1><p style="height:${lead}px">Prose</p>${body}</main>`)
  return (await measurePage(page)).dataStart
}

const TILE = '<dl><div data-reading><dt>Open roles</dt><dd>882</dd></div></dl>'
const BAR =
  '<ul><li>OpenAI <span data-reading style="display:block;height:8px;width:100px"></span> 7.1%</li></ul>'

test.describe('data first counts what a reader sees as data', () => {
  test('a table, a figure and a chart', async ({ page }) => {
    expect(await build(page, '<table><tr><td>1</td></tr></table>')).toBeGreaterThan(2)
    expect(await build(page, '<figure style="height:40px">chart</figure>')).toBeGreaterThan(2)
    expect(await build(page, '<svg role="img" width="100" height="40"></svg>')).toBeGreaterThan(2)
  })

  test('a figure tile and a share bar, each marked data-reading', async ({ page }) => {
    expect(await build(page, TILE)).toBeGreaterThan(2)
    expect(await build(page, BAR)).toBeGreaterThan(2)
    // The tile ahead of a table is where the data starts.
    expect(await build(page, `${TILE}<table><tr><td>1</td></tr></table>`, 100)).toBeLessThan(1)
  })

  test('not a tile that states a gap, a hidden table, or prose', async ({ page }) => {
    const gap = '<dl><div><dt>Revenue</dt><dd>None filed</dd></div></dl>'
    expect(await build(page, gap)).toBeNull()
    expect(await build(page, '<table hidden><tr><td>1</td></tr></table>')).toBeNull()
    expect(await build(page, '<p>Nothing to chart.</p>')).toBeNull()
  })
})
