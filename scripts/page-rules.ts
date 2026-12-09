// The link and length rules (test/lib/page-rules.ts) outside the gate.
//
//   bun run rules:measure                                  # table of what the last `bun run test:a11y` measured
//   bun run rules:measure --base https://frontierterm.com  # measure a live site and print the same table
//   bun run rules:baseline                                 # rewrite page-rules.baseline.json from the last sweep
//
// The gate runs on fixtures, which are thinner than production, so --base is how to see
// what a visitor gets. It makes one request per route, one after another, with no retry:
// each page loads once at 1440×900 and is resized to 390×844, as in the sweep.
//
// rules:baseline writes what the last sweep measured, so run `bun run test:a11y` first. It
// lowers an allowance as readily as it raises one: read the diff before committing, since
// a count that went up is a page that got worse.

import { chromium } from '@playwright/test'
import { parseArgs } from 'node:util'

import {
  BASELINE_FILE,
  BUDGET,
  DESKTOP,
  allowanceFor,
  isDataPage,
  measurePage,
  printBaseline,
  type Baseline,
  type Measured,
} from '../test/lib/page-rules'
import { readRun, writeBaseline } from '../test/lib/page-rules-files'
import { ROUTES } from '../test/lib/routes'

const { values } = parseArgs({
  options: {
    base: { type: 'string' },
    write: { type: 'boolean', default: false },
  },
})

interface Row {
  route: string
  measured?: Measured
  /** Why a live route has no measurement. */
  failed?: string
}

async function measureLive(base: string): Promise<Row[]> {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: DESKTOP })
  const rows: Row[] = []
  for (const route of ROUTES) {
    try {
      const response = await page.goto(base + route, { waitUntil: 'load', timeout: 45_000 })
      if (response?.status() !== 200) {
        rows.push({ route, failed: `HTTP ${response?.status() ?? 'no response'}` })
        continue
      }
      // A beacon that never settles should not hold the run; the heights are in by then.
      await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
      await page.evaluate(() => document.fonts.ready)
      rows.push({ route, measured: await measurePage(page) })
      await page.setViewportSize(DESKTOP)
    } catch (error) {
      rows.push({
        route,
        failed: error instanceof Error ? error.message.split('\n')[0]! : 'failed',
      })
    }
  }
  await browser.close()
  return rows
}

function lastSweep(): Row[] {
  const run = new Map(readRun().map((row) => [row.route, row.measured]))
  const missing = ROUTES.filter((route) => !run.has(route))
  if (missing.length) {
    console.error(
      `The last sweep measured ${run.size} of ${ROUTES.length} routes (no measurement for ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ', …' : ''}). Run \`bun run test:a11y\` first.`,
    )
    process.exit(1)
  }
  return ROUTES.map((route) => ({ route, measured: run.get(route)! }))
}

const over = (value: number, budget: number) => (value > budget ? `**${value}**` : String(value))

function table(rows: Row[]): string {
  const lines = [
    '| Route | Screens at 390 | Screens at 1440 | L1 machine links | L2 date links | L3 links out | N2 data starts | N3 past right edge |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ]
  for (const { route, measured: m, failed } of rows) {
    if (!m) {
      lines.push(`| ${route} | ${failed} | | | | | | |`)
      continue
    }
    const data = isDataPage(route)
    const linksOut = !data ? 'n/a' : m.linksOut.length === 0 ? '**0**' : String(m.linksOut.length)
    const dataStart = !data
      ? 'n/a'
      : m.dataStart === null
        ? '**none**'
        : over(m.dataStart, BUDGET.dataStart)
    lines.push(
      `| ${route} | ${over(m.phoneScreens, BUDGET.phoneScreens)} | ${over(m.desktopScreens, BUDGET.desktopScreens)} | ${m.machineLinks.length} | ${m.dateLinks.length} | ${linksOut} | ${dataStart} | ${m.pastRightEdge.length} |`,
    )
  }
  const measured = rows.flatMap((row) =>
    row.measured ? [{ route: row.route, m: row.measured }] : [],
  )
  const data = measured.filter((row) => isDataPage(row.route))
  const count = (list: typeof measured, test: (m: Measured) => boolean) =>
    list.filter((row) => test(row.m)).length
  const sum = (pick: (m: Measured) => number) => measured.reduce((n, row) => n + pick(row.m), 0)
  lines.push(
    '',
    `${measured.length} routes. Over ${BUDGET.phoneScreens} phone screens: ${count(measured, (m) => m.phoneScreens > BUDGET.phoneScreens)}. Over ${BUDGET.desktopScreens} desktop screens: ${count(measured, (m) => m.desktopScreens > BUDGET.desktopScreens)}. Data pages with no body link out: ${count(data, (m) => m.linksOut.length === 0)}. Data pages whose first table or chart starts after the first phone screen, or that have none: ${count(data, (m) => m.dataStart === null || m.dataStart > BUDGET.dataStart)}. Unlabelled machine links: ${sum((m) => m.machineLinks.length)}. Date-only links: ${sum((m) => m.dateLinks.length)}. Tables or figures past the right edge: ${sum((m) => m.pastRightEdge.length)}.`,
  )
  return lines.join('\n')
}

if (values.write) {
  const baseline: Baseline = {}
  for (const { route, measured } of lastSweep()) {
    const entry = allowanceFor(route, measured!)
    if (entry) baseline[route] = entry
  }
  writeBaseline(printBaseline(baseline, ROUTES))
  console.info(
    `${BASELINE_FILE}: ${Object.keys(baseline).length} of ${ROUTES.length} routes keep an allowance.`,
  )
} else {
  const rows = values.base ? await measureLive(values.base.replace(/\/$/, '')) : lastSweep()
  console.info(table(rows))
}
