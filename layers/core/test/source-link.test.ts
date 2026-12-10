import { describe, expect, it } from 'vitest'

import { fixtureText, manifest } from '#layers/core/test/pipeline/fixtures'
import { readSourcePages } from '~~/scripts/lib/source-pages'

// DESIGN.md › Link targets: a link opens a page a person can read. These pin that
// every URL the registry and the fixtures name resolves to one, so a source
// added as JSON or a feed without a `page:` fails here and not on a visitor.

const yaml = fixtureText('sources.yaml')

// What a `{placeholder}` in a registered URL stands for in a real row.
const SAMPLE: Record<string, string> = {
  n: '0001045810',
  cik: '0001045810',
  cik_number: '1045810',
  accession_digits: '000104581026000123',
  accession_no: '0001045810-26-000123',
  document: 'nvda-20261025.htm',
  prefix: 'nvda',
  period: '20261025',
  start: '2026-06-17',
  end: '2026-12-08',
  yesterday: '2026-12-07',
  round: 'v6.0',
  stamp: '20261208120000',
  slug: 'gpt-6-astra',
}
const filled = (url: string) =>
  url.replace(/\{([a-z_]+)\}/g, (_, name: string) => {
    const sample = SAMPLE[name]
    if (sample === undefined) throw new Error(`no sample for {${name}} in ${url}`)
    return sample
  })

/** Every URL a `url`-like or `page` field in sources.yaml holds. */
const registered = [
  ...new Set(
    [...yaml.matchAll(/^\s+(?:- )?[a-z_]*(?:url|page)[a-z_]*:\s+(https?:\/\/\S.*?)\s*$/gm)].map(
      (m) => filled(m[1]!),
    ),
  ),
]
// Fetched URLs no page prints as a source link: a call's transcript job at
// AssemblyAI (the row links its `page_url`, the company's own call page),
// our own API, which a page reaches as a route, and the table a held MLPerf
// round publishes, which the recipe refuses and no row cites.
const NEVER_LINKED =
  /^https:\/\/(api\.assemblyai\.com\/v2\/transcript\/|frontierterm\.com\/api\/|raw\.githubusercontent\.com\/mlcommons\/inference_results_v[\d.]+\/main\/summary\.json$)/
const fixtureUrls = [...new Set(manifest.fixtures.map((f) => f.source_url))].filter(
  (url) => !NEVER_LINKED.test(url),
)

describe('SOURCE_PAGES', () => {
  it('is what sources.yaml says: run `bun run sources:pages` after editing a `page:`', () => {
    expect(SOURCE_PAGES).toEqual(readSourcePages(yaml))
  })

  it('names only pages', () => {
    for (const [, page] of SOURCE_PAGES) expect([page, sourceFormat(page)]).toEqual([page, null])
  })
})

describe('sourceLink', () => {
  it('finds a readable page for every URL in sources.yaml and the fixture manifest', () => {
    expect(registered.length).toBeGreaterThan(200)
    expect(fixtureUrls.length).toBeGreaterThan(300)
    const unreadable = [...registered, ...fixtureUrls].flatMap((url) => {
      const { page } = sourceLink(url)
      if (page === null) return [`${url}: no page`]
      return sourceFormat(page) === null ? [] : [`${url}: ${page} is ${sourceFormat(page)}`]
    })
    expect(unreadable).toEqual([])
  })

  it('leaves a page as it is', () => {
    for (const url of [
      'https://developers.openai.com/api/docs/pricing.md',
      'https://platform.claude.com/docs/en/api/rate-limits.md',
      'https://www.sec.gov/Archives/edgar/data/789019/000119312526436133/msft-20260930.htm',
      'https://www.sec.gov/Archives/edgar/data/1807794/000162828026059795/0001628280-26-059795-index.htm',
      'https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=0001046179&type=6-K',
      'https://openapi.twse.com.tw/',
      'https://s204.q4cdn.com/645488518/files/content_files/Q4FY26-Earnings-Call_Transcript.pdf',
      'https://www.coreweave.com/pricing',
    ]) {
      expect(sourceLink(url)).toEqual({ url, page: url, format: null })
    }
  })

  it('sends an EDGAR folder to the filing’s index page, with no second link', () => {
    expect(
      sourceLink('https://www.sec.gov/Archives/edgar/data/789019/000119312526436133/'),
    ).toEqual({
      url: 'https://www.sec.gov/Archives/edgar/data/789019/000119312526436133/',
      page: 'https://www.sec.gov/Archives/edgar/data/789019/000119312526436133/0001193125-26-436133-index.htm',
      format: null,
    })
    expect(
      sourceLink('https://www.sec.gov/Archives/edgar/data/789019/000119312526436133').page,
    ).toMatch(/0001193125-26-436133-index\.htm$/)
  })

  it('sends an XBRL instance to its filing’s index and labels the file', () => {
    const url =
      'https://www.sec.gov/Archives/edgar/data/1652044/000165204426000084/goog-20260930_htm.xml'
    expect(sourceLink(url)).toMatchObject({
      page: 'https://www.sec.gov/Archives/edgar/data/1652044/000165204426000084/0001652044-26-000084-index.htm',
      format: 'XML',
    })
  })

  it('sends a company’s EDGAR JSON to its filing list, registered or not', () => {
    const page = 'https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=0002130357'
    for (const url of [
      'https://data.sec.gov/submissions/CIK0002130357.json',
      'https://data.sec.gov/api/xbrl/companyfacts/CIK0002130357.json',
      'https://data.sec.gov/api/xbrl/companyconcept/CIK0002130357/us-gaap/Revenues.json',
    ]) {
      expect(sourceLink(url)).toMatchObject({ page, format: 'JSON' })
    }
  })

  it('sends a full-text search to EDGAR’s search page with the same query', () => {
    expect(
      sourceLink('https://efts.sec.gov/LATEST/search-index?q=%22OpenAI%22&forms=S-1'),
    ).toMatchObject({
      page: 'https://www.sec.gov/edgar/search/#/q=%22OpenAI%22&forms=S-1',
      format: 'API',
    })
  })

  it('reads a registered page past the query string and the parts that vary by run', () => {
    expect(
      sourceLink('https://api.ashbyhq.com/posting-api/job-board/openai?includeCompensation=true'),
    ).toMatchObject({ page: 'https://jobs.ashbyhq.com/openai', format: 'API' })
    expect(
      sourceLink('https://api.npmjs.org/downloads/range/2026-06-17:2026-12-08/@anthropic-ai/sdk'),
    ).toMatchObject({ page: 'https://www.npmjs.com/package/@anthropic-ai/sdk', format: 'API' })
    expect(sourceLink('https://status.x.ai/feed.xml')).toMatchObject({
      page: 'https://status.x.ai/',
      format: 'feed',
    })
    expect(sourceLink('https://epoch.ai/data/eci_scores.csv')).toMatchObject({
      page: 'https://epoch.ai/eci',
      format: 'CSV',
    })
    expect(
      sourceLink('https://www.eia.gov/electricity/data/eia861/zip/f8612025.zip'),
    ).toMatchObject({ page: 'https://www.eia.gov/electricity/data/eia861/', format: 'ZIP' })
  })

  it('follows the two vendor schemes no registry entry lists', () => {
    expect(
      sourceLink(
        'https://api.github.com/search/issues?q=is:pr head:codex/ created:2026-12-07&per_page=1',
      ),
    ).toMatchObject({
      page: 'https://github.com/search?q=is%3Apr%20head%3Acodex%2F%20created%3A2026-12-07&type=pullrequests',
      format: 'API',
    })
    // The Anthropic status source read this URL before it moved to the Atom feed.
    expect(sourceLink('https://status.claude.com/api/v2/incidents.json')).toMatchObject({
      page: 'https://status.claude.com/history',
      format: 'JSON',
    })
  })

  it('sends a Wayback capture’s raw bytes to the capture a person can read', () => {
    expect(
      sourceLink('https://web.archive.org/web/20241212110340id_/https://openai.com/api/pricing/'),
    ).toMatchObject({
      page: 'https://web.archive.org/web/20241212110340/https://openai.com/api/pricing/',
      format: null,
    })
    // A captured feed has no replay to read: the year's calendar of captures.
    expect(
      sourceLink(
        'https://web.archive.org/web/20240503023126id_/https://status.openai.com/history.atom',
      ),
    ).toMatchObject({
      page: 'https://web.archive.org/web/2024*/https://status.openai.com/history.atom',
      format: 'feed',
    })
  })

  it('gives a file beside a registered source that source’s page', () => {
    const grid = 'https://www.eia.gov/electricity/gridmonitor/'
    expect(
      sourceLink(
        'https://www.eia.gov/electricity/gridmonitor/sixMonthFiles/EIA930_BALANCE_2026_Jul_Dec.csv',
      ),
    ).toMatchObject({ page: grid, format: 'CSV' })
    expect(
      sourceLink('https://www.eia.gov/electricity/data/eia861/zip/f8612024.zip'),
    ).toMatchObject({ page: 'https://www.eia.gov/electricity/data/eia861/', format: 'ZIP' })
    expect(
      sourceLink(
        'https://comtradeapi.un.org/public/v1/preview/C/M/HS?reporterCode=410&period=202512',
      ),
    ).toMatchObject({ page: 'https://comtradeplus.un.org/', format: 'API' })
    // Epoch's files sit in one folder and belong to different datasets: no guess.
    expect(sourceLink('https://epoch.ai/data/another_dataset.csv').page).toBeNull()
  })

  it('says so when a URL is not a page and no page is known', () => {
    expect(sourceLink('https://example.com/data/export.json')).toEqual({
      url: 'https://example.com/data/export.json',
      page: null,
      format: 'JSON',
    })
    expect(sourcePage('https://example.com/data/export.json')).toBe(
      'https://example.com/data/export.json',
    )
  })

  it('passes through what is not a URL', () => {
    expect(sourceLink('not a url')).toEqual({ url: 'not a url', page: 'not a url', format: null })
  })
})
