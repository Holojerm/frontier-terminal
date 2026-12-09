// The judging behind the browser sweep's link and length rules (test/lib/page-rules.ts):
// what counts as a machine target, a date-only link and a link out, and when a route's
// measurement or its baseline entry fails. The measuring itself needs a browser.

import { describe, expect, it } from 'vitest'

import {
  allowanceFor,
  assemble,
  isDateOnly,
  isLinkOut,
  judge,
  machineKind,
  printBaseline,
  strayRoutes,
  type Measured,
} from './lib/page-rules'

const SITE = ['http://localhost:3105', 'https://frontierterm.com']

const clean: Measured = {
  phoneScreens: 6,
  desktopScreens: 3,
  machineLinks: [],
  dateLinks: [],
  linksOut: ['/labs/openai', '/revenue'],
  dataStart: 0.6,
  pastRightEdge: [],
}

describe('L1 machine targets', () => {
  it.each([
    ['https://status.example.com/api/v2/summary.json', 'json'],
    ['https://example.com/feed.xml', 'xml'],
    ['https://example.com/prices.CSV', 'csv'],
    [
      'https://www.sec.gov/Archives/edgar/data/1/000000000126000001/0000000001-26-000001.txt',
      'txt',
    ],
    ['https://example.com/blog.rss', 'rss'],
    ['https://example.com/blog.atom', 'atom'],
    ['https://example.com/bulk.zip', 'zip'],
    ['https://example.com/gkg.csv.gz', 'gz'],
    ['https://data.sec.gov/submissions/CIK0000000001', 'api'],
    ['https://www.sec.gov/Archives/edgar/data/1018724/000101872426000004/', 'folder'],
    ['https://api.example.com/models', 'api'],
    ['https://boards-api.example.io/boards/acme', 'api'],
    ['https://example.com/api/v1/jobs', 'api'],
    ['https://frontierterm.com/api/prices', 'api'],
    ['http://localhost:3105/export/prices', 'export'],
  ])('%s is %s', (href, kind) => {
    expect(machineKind(href, SITE)).toBe(kind)
  })

  it.each([
    'https://www.sec.gov/Archives/edgar/data/1018724/000101872426000004/0001018724-26-000004-index.htm',
    'https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=0001018724',
    'https://example.com/api/pricing',
    'https://example.com/docs/report.pdf',
    'https://therapi.example.com/',
    'https://openapi.example.com.tw/',
    'https://frontierterm.com/prices',
    'https://other.example.com/export/prices',
    'mailto:someone@example.com',
    'not a url',
  ])('%s is a page', (href) => {
    expect(machineKind(href, SITE)).toBeNull()
  })

  it('counts a machine link only when it has no data-format', () => {
    const link = { href: 'https://example.com/a.json', text: 'JSON', inNav: false }
    const page = {
      path: '/prices',
      origins: SITE,
      screens: 3,
      firstData: 400,
      pastRightEdge: [],
      links: [
        { ...link, labelled: true },
        { ...link, labelled: false },
      ],
    }
    expect(assemble(page, 2).machineLinks).toEqual(['json https://example.com/a.json'])
  })
})

describe('L2 date-only link text', () => {
  it.each([
    '2026-12-09',
    '2026-12-09 14:32 UTC',
    '2026-12-09T14:32:00Z',
    'Dec 9, 2026',
    '9 December 2026',
    'Sept. 3',
    'Tue, Dec 9 at 2:32 pm ET',
    '12/09/2026',
    '14:32',
    '3h ago',
    '2 days ago',
    'yesterday',
  ])('%s is only a date or time', (text) => {
    expect(isDateOnly(text)).toBe(true)
  })

  it.each([
    'sec.gov',
    '10-K',
    '2026',
    '42',
    'Q3 2026',
    'FY2025',
    '8-K · Dec 9, 2026',
    'Filing index, 2026-12-09',
    'May revenue',
    '',
  ])('%s is not', (text) => {
    expect(isDateOnly(text)).toBe(false)
  })
})

describe('L3 links out', () => {
  it('counts another page of the site, under either origin', () => {
    expect(isLinkOut('http://localhost:3105/labs/openai', '/prices', SITE)).toBe(true)
    expect(isLinkOut('https://frontierterm.com/filings/0001-26-000001', '/prices', SITE)).toBe(true)
  })

  it.each([
    'http://localhost:3105/prices#openai',
    'http://localhost:3105/prices?tab=history',
    'http://localhost:3105/prices/',
    'http://localhost:3105/export/prices.csv',
    'http://localhost:3105/api/prices',
    'http://localhost:3105/alerts.xml',
    'http://localhost:3105/data#methods',
    'http://localhost:3105/license',
    'https://www.sec.gov/',
  ])('%s is not a link out of /prices', (href) => {
    expect(isLinkOut(href, '/prices', SITE)).toBe(false)
  })

  it('leaves a link inside a nav out of the count', () => {
    const page = {
      path: '/prices',
      origins: SITE,
      screens: 3,
      firstData: 400,
      pastRightEdge: [],
      links: [
        { href: 'http://localhost:3105/labs/openai', text: 'OpenAI', labelled: false, inNav: true },
        { href: 'http://localhost:3105/revenue', text: 'Revenue', labelled: false, inNav: false },
      ],
    }
    expect(assemble(page, 2).linksOut).toEqual(['/revenue'])
  })
})

describe('judge', () => {
  it('passes a clean route with no entry', () => {
    expect(judge('/prices', clean)).toEqual([])
  })

  it('fails a route with no entry on every rule it breaks', () => {
    const failures = judge('/prices', {
      phoneScreens: 12.1,
      desktopScreens: 8.1,
      machineLinks: ['json https://example.com/a.json'],
      dateLinks: ['Dec 9, 2026'],
      linksOut: [],
      dataStart: 1.1,
      pastRightEdge: ['table Prices'],
    })
    expect(failures.map((line) => line.slice(0, 2))).toEqual([
      'L1',
      'L2',
      'N1',
      'N1',
      'N3',
      'L3',
      'N2',
    ])
  })

  it('holds a listed route to its ceiling, not to the budget', () => {
    expect(judge('/power', { ...clean, phoneScreens: 32.6 }, { phoneScreens: 38 })).toEqual([])
    expect(judge('/power', { ...clean, phoneScreens: 38.1 }, { phoneScreens: 38 })).toHaveLength(1)
  })

  it('calls a ceiling stale only once the route is well under budget', () => {
    // Just under the budget of 12 could be over it on the other machine.
    expect(judge('/power', { ...clean, phoneScreens: 11.9 }, { phoneScreens: 14 })).toEqual([])
    const stale = judge('/power', { ...clean, phoneScreens: 10.7 }, { phoneScreens: 14 })
    expect(stale).toHaveLength(1)
    expect(stale[0]).toContain('bun run rules:baseline')
  })

  it('holds counts exactly: more fails, and fewer is a stale entry', () => {
    const two = { ...clean, machineLinks: ['json a', 'json b'] }
    expect(judge('/prices', two, { machineLinks: 2 })).toEqual([])
    expect(judge('/prices', two, { machineLinks: 1 })[0]).toContain('the baseline allows 1')
    expect(judge('/prices', two, { machineLinks: 3 })[0]).toContain('bun run rules:baseline')
  })

  it('fails a page that gained a link out while the baseline says it has none', () => {
    expect(judge('/credit', { ...clean, linksOut: [] }, { noLinkOut: true })).toEqual([])
    expect(judge('/credit', clean, { noLinkOut: true })[0]).toContain('bun run rules:baseline')
  })

  it('passes a data page with nothing to put first', () => {
    // An index of theses, a filter that matches nothing: N2 orders a page, it does not
    // demand a table.
    expect(judge('/theses', { ...clean, dataStart: null })).toEqual([])
    expect(allowanceFor('/theses', { ...clean, dataStart: null })).toBeUndefined()
    // A ceiling kept from when the page had one is stale.
    const stale = judge('/theses', { ...clean, dataStart: null }, { dataStart: 1.4 })
    expect(stale).toHaveLength(1)
    expect(stale[0]).toContain('bun run rules:baseline')
  })

  it('fails data that starts below the first phone screen', () => {
    expect(judge('/signals', { ...clean, dataStart: 1.1 })[0]).toContain(
      'N2 first table, chart or reading starts',
    )
    expect(judge('/signals', { ...clean, dataStart: 1 })).toEqual([])
  })

  it('applies L3 and N2 to data pages only', () => {
    const late = { ...clean, linksOut: [], dataStart: 2 }
    expect(judge('/about', late)).toEqual([])
    expect(judge('/data', late)).toEqual([])
    expect(judge('/about', late, { noLinkOut: true })).toHaveLength(1)
    expect(judge('/alerts?tab=track-record', late)).toHaveLength(2)
  })
})

describe('the written baseline', () => {
  it('gives a clean route no entry', () => {
    expect(allowanceFor('/prices', clean)).toBeUndefined()
  })

  it('rounds a ceiling up with headroom and never records the measured height', () => {
    expect(allowanceFor('/power', { ...clean, phoneScreens: 32.6, dataStart: 1.6 })).toEqual({
      phoneScreens: 38,
      dataStart: 1.9,
    })
  })

  it('lists a route just under a budget, so both machines agree it is listed', () => {
    expect(allowanceFor('/hiring', { ...clean, phoneScreens: 11.7 })).toEqual({ phoneScreens: 14 })
    expect(allowanceFor('/hiring', { ...clean, phoneScreens: 11.3 })).toBeUndefined()
  })

  it('passes its own entry', () => {
    const worst: Measured = {
      phoneScreens: 30.6,
      desktopScreens: 9.2,
      machineLinks: ['json a'],
      dateLinks: ['Dec 9'],
      linksOut: [],
      dataStart: 1.6,
      pastRightEdge: ['table A', 'figure B'],
    }
    expect(judge('/dependencies', worst, allowanceFor('/dependencies', worst))).toEqual([])
  })

  it('prints one route per line in sweep order', () => {
    const baseline = {
      '/b': { noLinkOut: true as const },
      '/a': { phoneScreens: 14, dateLinks: 2 },
    }
    expect(printBaseline(baseline, ['/a', '/b', '/c'])).toBe(
      '{\n  "/a": { "phoneScreens": 14, "dateLinks": 2 },\n  "/b": { "noLinkOut": true }\n}\n',
    )
  })

  it('names entries for routes the sweep no longer visits', () => {
    expect(strayRoutes({ '/gone': { noLinkOut: true } }, ['/a'])).toEqual(['/gone'])
  })
})
