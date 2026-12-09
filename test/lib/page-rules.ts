// DESIGN.md's six numeric rules for links and page length, measured on a rendered page.
//
//   L1  Link targets  no link in `main` opens a machine-readable target unless it carries
//                     `data-format` (the label that says what it opens)
//   L2  Link text     no link in `main` whose only text is a date or a time
//   L3  Links out     a data page links from its body to another data page of the site
//   N1  Length        at most 12 screens at 390×844 and 8 at 1440×900
//   N2  Data first    on a data page the first table, chart or reading starts on the first
//                     phone screen; a page with none has nothing to put first
//   N3  Right edge    at 390 wide no table cell or figure in `main` reaches past the right edge
//
// test/a11y/accessibility.spec.ts measures every route in the page load it already makes
// and holds each to page-rules.baseline.json: today's violations, which may only shrink.
// scripts/page-rules.ts runs the same measurement against a live site and rewrites the
// baseline from the last sweep.
//
// Heights differ between a Mac and the merge queue's Linux VM, so the baseline never holds
// a measured height. A route over a budget is listed with a ceiling about 15% above what it
// measured. A route within NEAR of a budget is listed too, and an entry is stale only once
// the route is twice NEAR under budget, so the two machines agree on which routes are listed.
// Counts (L1, L2, N3) are exact.
//
// Nothing here imports Playwright or the file system at run time: test/page-rules.test.ts
// runs the judging in vitest.

import type { Page } from '@playwright/test'

import { settle } from './settle'

export const PHONE = { width: 390, height: 844 }
export const DESKTOP = { width: 1440, height: 900 }

/** Screens of document height (N1), and screens down to the first data (N2). */
export const BUDGET = { phoneScreens: 12, desktopScreens: 8, dataStart: 1 }
const HEADROOM = 1.15
const NEAR = 0.05

export const BASELINE_FILE = 'page-rules.baseline.json'
const REWRITE = `Run \`bun run rules:baseline\` after this sweep and commit ${BASELINE_FILE}.`

/**
 * What N2 counts as data: a table, a chart, and the two primitives that print a figure
 * without either. `data-reading` is set by TerminalFigure when it has a value (a readout
 * tile, a scorecard cell) and by TerminalBar when it has one (a row of a share-bar list).
 * A tile or bar that states a gap carries no mark: a gap is not a figure.
 */
export const DATA_MARKS = ['table', 'figure', 'svg[role="img"]', '[data-reading]']

/** L3 and N2 apply to data pages: every swept route but these. */
const NOT_DATA = ['/about', '/contact', '/license', '/data']
export const isDataPage = (route: string) => !NOT_DATA.includes(route.split(/[?#]/)[0]!)

/** What one route measured. Lists carry what a failure message needs to name. */
export interface Measured {
  /** N1: document height over viewport height. */
  phoneScreens: number
  desktopScreens: number
  /** L1: each unlabelled link to a machine-readable target, as "kind url". */
  machineLinks: string[]
  /** L2: the text of each link that is only a date or a time. */
  dateLinks: string[]
  /** L3: the other pages of the site the body links to. */
  linksOut: string[]
  /** N2: screens down to the first data (DATA_MARKS) at 390×844; null when the page has none. */
  dataStart: number | null
  /** N3: each table or figure with a cell past the right edge at 390 wide. */
  pastRightEdge: string[]
}

/** What the baseline lets one route keep. A route with no entry is allowed nothing. */
export interface Allowance {
  /** N1 ceilings, in screens. */
  phoneScreens?: number
  desktopScreens?: number
  /** N2 ceiling in phone screens. */
  dataStart?: number
  /** L3: the page has no body link out today. */
  noLinkOut?: true
  /** L1, L2, N3: exact counts. */
  machineLinks?: number
  dateLinks?: number
  pastRightEdge?: number
}

export type Baseline = Record<string, Allowance>

// ── L1 ────────────────────────────────────────────────────────────────────────

const MACHINE_FILE = /\.(json|xml|csv|txt|rss|atom|zip|gz)$/i
const OWN_MACHINE_PATH = /^\/(api|export)(\/|$)/

/**
 * What kind of machine-readable target a link opens, or null for a page a person can read.
 * `origins` are the site's own (the one being measured and its canonical one).
 */
export function machineKind(href: string, origins: readonly string[]): string | null {
  let url: URL
  try {
    url = new URL(href)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  const path = url.pathname
  if (origins.includes(url.origin) && OWN_MACHINE_PATH.test(path)) {
    return path.startsWith('/api') ? 'api' : 'export'
  }
  const file = path.match(MACHINE_FILE)
  if (file) return file[1]!.toLowerCase()
  if (url.hostname === 'data.sec.gov' || url.hostname === 'efts.sec.gov') return 'api'
  if (url.hostname === 'www.sec.gov' && /^\/Archives\/edgar\/data\/\d+\/[\d-]+\/?$/i.test(path)) {
    return 'folder'
  }
  // An API by its name: a host label that is `api`, `openapi` or ends in `-api`, or a
  // versioned /api/v1/ path. A bare /api/ is also where docs and price pages live, and a
  // host's front page is a page whatever the host is called.
  const apiHost = /(^|\.)([a-z0-9-]+-)?(open)?api\./.test(url.hostname) && path !== '/'
  if (apiHost || /\/api\/v\d+(\/|$)/.test(path)) return 'api'
  return null
}

// ── L2 ────────────────────────────────────────────────────────────────────────

const MONTH =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?'
const WEEKDAY =
  'mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?'
const UNIT =
  'seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|wks?|w|months?|mo|years?|yrs?|y'
/** Any one of these makes a text a date or a time. */
const DATE_PARTS = [
  /\b\d{4}-\d{2}-\d{2}(?:t\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?)?z?\b/g,
  /\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g,
  /\b\d{1,2}:\d{2}(?::\d{2})?\b/g,
  new RegExp(`\\b(?:${MONTH})\\b`, 'g'),
  new RegExp(`\\b(?:${WEEKDAY})\\b`, 'g'),
  new RegExp(`\\b(?:\\d+|an?)\\s*(?:${UNIT})\\s+ago\\b`, 'g'),
  /\b(?:just now|yesterday|today)\b/g,
]
/** What may sit beside them: a day or year number, a zone, joining words and punctuation. */
const DATE_FILLER =
  /\b\d{1,4}(?:st|nd|rd|th)?\b|\b(?:utc|gmt|[ecmp][sd]?t|z|am|pm|at|on)\b|[^a-z0-9]/g

/** True when a link's text is a date or a time and nothing else. A bare number is not one,
 *  and neither is a period ("Q3 2026", "FY2025"), which names a document's span. */
export function isDateOnly(text: string): boolean {
  let rest = text.toLowerCase()
  let dated = false
  for (const part of DATE_PARTS) {
    const cut = rest.replace(part, ' ')
    if (cut !== rest) dated = true
    rest = cut
  }
  return dated && rest.replace(DATE_FILLER, '') === ''
}

// ── L3 ────────────────────────────────────────────────────────────────────────

/** A link to another data page of the site: not this page (an anchor, a tab, a filter), not
 *  /export, /api or a file, and not the reference pages every page's frame links
 *  (TerminalPage prints /data and /license under each page). */
export function isLinkOut(href: string, pagePath: string, origins: readonly string[]): boolean {
  let url: URL
  try {
    url = new URL(href)
  } catch {
    return false
  }
  const path = url.pathname.replace(/(.)\/$/, '$1')
  if (!origins.includes(url.origin) || path === pagePath.replace(/(.)\/$/, '$1')) return false
  return !OWN_MACHINE_PATH.test(path) && !MACHINE_FILE.test(path) && !NOT_DATA.includes(path)
}

// ── Measuring ─────────────────────────────────────────────────────────────────

interface RawLink {
  href: string
  /** Text a sighted reader sees: `sr-only` text is left out. */
  text: string
  labelled: boolean
  inNav: boolean
}

interface RawPage {
  path: string
  origins: string[]
  screens: number
  links: RawLink[]
  /** Pixels down to the first visible data (DATA_MARKS), or null. */
  firstData: number | null
  pastRightEdge: string[]
}

/** Runs in the page, at whatever viewport it has. Self-contained: it is serialized, so
 *  what counts as data is passed in. */
function collect(marks: string[]): RawPage {
  const main = document.querySelector('main') ?? document.body
  const shown = (el: Element) => {
    const box = el.getBoundingClientRect()
    return box.width > 1 && box.height > 1
  }
  const text = (el: Element) => {
    let out = ''
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.parentElement?.closest('.sr-only')) out += node.nodeValue
    }
    return out.replace(/\s+/g, ' ').trim()
  }

  const origins = [location.origin]
  const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href
  if (canonical && new URL(canonical).origin !== location.origin) {
    origins.push(new URL(canonical).origin)
  }

  // Every link in the DOM, a closed tab's included: a reader can open the tab.
  const links = [...main.querySelectorAll<HTMLAnchorElement>('a[href]')].map((a) => ({
    href: a.href,
    text: text(a),
    labelled: a.hasAttribute('data-format'),
    inNav: a.closest('nav, [role="navigation"]') !== null,
  }))

  const CHART = 'figure, svg[role="img"]'
  const tops = [...main.querySelectorAll(marks.join(', '))]
    .filter(shown)
    .map((el) => el.getBoundingClientRect().top + window.scrollY)

  // A stacked table's header row is clipped to 1px for screen readers (TerminalTable
  // `stack`); its cells keep a wide box nobody sees.
  const clipped = new Map<Element, boolean>()
  const inClippedGroup = (cell: Element) => {
    const group = cell.closest('thead, tbody, tfoot')
    if (!group) return false
    if (!clipped.has(group)) clipped.set(group, !shown(group))
    return clipped.get(group)!
  }
  const name = (el: Element) => {
    const table = el.closest('table') ?? el
    const label =
      table.getAttribute('aria-label') ??
      table.querySelector('caption')?.textContent ??
      table.closest('section, article')?.querySelector('h1, h2, h3')?.textContent ??
      ''
    return `${table.tagName.toLowerCase()} ${label.replace(/\s+/g, ' ').trim().slice(0, 60)}`.trim()
  }
  const past = new Map<Element, string>()
  for (const el of main.querySelectorAll(`td, th, ${CHART}`)) {
    const owner = el.closest('table') ?? el
    if (past.has(owner) || el.closest('.sr-only') || !shown(el) || inClippedGroup(el)) continue
    if (el.getBoundingClientRect().right > window.innerWidth + 1) past.set(owner, name(el))
  }

  return {
    path: location.pathname,
    origins,
    screens: document.documentElement.scrollHeight / window.innerHeight,
    links,
    firstData: tops.length ? Math.min(...tops) : null,
    pastRightEdge: [...past.values()],
  }
}

const tenth = (n: number) => Math.round(n * 10) / 10

/** Judges what `collect` saw at phone width, with the desktop height beside it. */
export function assemble(phone: RawPage, desktopScreens: number): Measured {
  const machineLinks: string[] = []
  const dateLinks: string[] = []
  const linksOut = new Set<string>()
  for (const link of phone.links) {
    const kind = machineKind(link.href, phone.origins)
    if (kind && !link.labelled) machineLinks.push(`${kind} ${link.href}`)
    if (isDateOnly(link.text)) dateLinks.push(link.text)
    if (!link.inNav && isLinkOut(link.href, phone.path, phone.origins)) {
      linksOut.add(new URL(link.href).pathname)
    }
  }
  return {
    phoneScreens: tenth(phone.screens),
    desktopScreens: tenth(desktopScreens),
    machineLinks,
    dateLinks,
    linksOut: [...linksOut],
    dataStart: phone.firstData === null ? null : tenth(phone.firstData / PHONE.height),
    pastRightEdge: phone.pastRightEdge,
  }
}

/**
 * Measures a page that has already loaded, by resizing it: no second request. Leaves the
 * page at phone size.
 */
export async function measurePage(page: Page): Promise<Measured> {
  await page.setViewportSize(DESKTOP)
  await settle(page)
  const desktopScreens = await page.evaluate(
    () => document.documentElement.scrollHeight / window.innerHeight,
  )
  await page.setViewportSize(PHONE)
  await settle(page)
  return assemble(await page.evaluate(collect, DATA_MARKS), desktopScreens)
}

// ── Judging ───────────────────────────────────────────────────────────────────

const listed = (items: string[]) =>
  items.length > 5
    ? `${items.slice(0, 5).join(' | ')} | and ${items.length - 5} more`
    : items.join(' | ')

/** A ceiling about 15% over what a route measured, rounded up to `step` screens. */
const ceiling = (value: number, step: number) =>
  Math.round(Math.ceil((value * HEADROOM) / step) * step * 10) / 10

function judgeCeiling(
  out: string[],
  rule: string,
  what: string,
  value: number,
  budget: number,
  allowed: number | undefined,
) {
  if (allowed === undefined) {
    if (value > budget) out.push(`${rule} ${what} ${value}; the budget is ${budget}.`)
  } else if (value > allowed) {
    out.push(`${rule} ${what} ${value}, past its ceiling of ${allowed} (the budget is ${budget}).`)
  } else if (value <= budget * (1 - 2 * NEAR)) {
    out.push(
      `${rule} ${what} ${value}, back under the budget of ${budget}, but the baseline still allows ${allowed}. ${REWRITE}`,
    )
  }
}

function judgeCount(
  out: string[],
  rule: string,
  what: string,
  found: string[],
  allowed: number | undefined,
) {
  const was = allowed ?? 0
  if (found.length > was) {
    out.push(`${rule} ${found.length} ${what}; the baseline allows ${was}: ${listed(found)}`)
  } else if (found.length < was) {
    out.push(
      `${rule} ${found.length} ${what}, down from the ${was} the baseline allows. ${REWRITE}`,
    )
  }
}

/** Every way a route breaks a rule beyond its allowance, or has an allowance it no longer needs. */
export function judge(route: string, m: Measured, allowed: Allowance = {}): string[] {
  const out: string[] = []
  judgeCount(
    out,
    'L1',
    'links to a machine-readable target without data-format',
    m.machineLinks,
    allowed.machineLinks,
  )
  judgeCount(out, 'L2', 'links whose only text is a date or time', m.dateLinks, allowed.dateLinks)
  judgeCeiling(
    out,
    'N1',
    'screens at 390×844:',
    m.phoneScreens,
    BUDGET.phoneScreens,
    allowed.phoneScreens,
  )
  judgeCeiling(
    out,
    'N1',
    'screens at 1440×900:',
    m.desktopScreens,
    BUDGET.desktopScreens,
    allowed.desktopScreens,
  )
  judgeCount(
    out,
    'N3',
    'tables or figures past the right edge at 390 wide',
    m.pastRightEdge,
    allowed.pastRightEdge,
  )

  if (!isDataPage(route)) {
    if (allowed.noLinkOut || allowed.dataStart !== undefined) {
      out.push(
        `L3 and N2 do not apply to ${route}, but the baseline has an entry for them. ${REWRITE}`,
      )
    }
    return out
  }

  if (m.linksOut.length === 0 && !allowed.noLinkOut) {
    out.push('L3 no link in the body to another page of the site.')
  } else if (m.linksOut.length > 0 && allowed.noLinkOut) {
    out.push(`L3 the body links to another page now, but the baseline says it does not. ${REWRITE}`)
  }

  // N2 orders a page. One with no table, chart or reading (an index of theses, a filter
  // that matches nothing) has nothing to put first, so only a leftover ceiling is wrong.
  if (m.dataStart === null) {
    if (allowed.dataStart !== undefined) {
      out.push(
        `N2 no table, chart or reading on the page now, but the baseline keeps a ceiling for one. ${REWRITE}`,
      )
    }
  } else {
    judgeCeiling(
      out,
      'N2',
      'first table, chart or reading starts, in phone screens, at',
      m.dataStart,
      BUDGET.dataStart,
      allowed.dataStart,
    )
  }
  return out
}

/** The entry a route gets in a freshly written baseline; undefined when it needs none. */
export function allowanceFor(route: string, m: Measured): Allowance | undefined {
  const near = (value: number, budget: number) => value > budget * (1 - NEAR)
  const entry: Allowance = {}
  if (near(m.phoneScreens, BUDGET.phoneScreens)) entry.phoneScreens = ceiling(m.phoneScreens, 1)
  if (near(m.desktopScreens, BUDGET.desktopScreens)) {
    entry.desktopScreens = ceiling(m.desktopScreens, 1)
  }
  if (isDataPage(route)) {
    if (m.dataStart !== null && near(m.dataStart, BUDGET.dataStart)) {
      entry.dataStart = ceiling(m.dataStart, 0.1)
    }
    if (m.linksOut.length === 0) entry.noLinkOut = true
  }
  if (m.machineLinks.length) entry.machineLinks = m.machineLinks.length
  if (m.dateLinks.length) entry.dateLinks = m.dateLinks.length
  if (m.pastRightEdge.length) entry.pastRightEdge = m.pastRightEdge.length
  return Object.keys(entry).length ? entry : undefined
}

/** Baseline entries for routes the sweep no longer visits. */
export function strayRoutes(baseline: Baseline, routes: readonly string[]): string[] {
  return Object.keys(baseline).filter((route) => !routes.includes(route))
}

/** One line per route, in sweep order, so a diff shows exactly which route moved. */
export function printBaseline(baseline: Baseline, routes: readonly string[]): string {
  const lines = routes
    .filter((route) => baseline[route])
    .map((route) => {
      const fields = Object.entries(baseline[route]!).map(
        ([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`,
      )
      return `  ${JSON.stringify(route)}: { ${fields.join(', ')} }`
    })
  return `{\n${lines.join(',\n')}\n}\n`
}
