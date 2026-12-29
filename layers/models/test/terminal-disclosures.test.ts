import { beforeEach, describe, expect, it } from 'vitest'

import { deriveSources } from '#server/registries/derived'
import { pendingChanges } from '#layers/core/server/pipeline/judge/pending'
import { runRefresh } from '../../core/server/pipeline/refresh'
import { fixtureText, manifest, raw } from '#layers/core/test/pipeline/fixtures'
import { indexPage, withReport } from './pipeline/misalignment-index'
import { wipeStore } from '#layers/core/test/pipeline/harness'
import { statedDiscovery } from '../server/utils/terminal-disclosures'

// The disclosures axis end to end: poll the index, derive one page per
// report from the stored rows, poll those, and read the payload the page and
// the MCP tool serve. Then a second index tick where one report's printed
// date moves (a revision) and a new report appears.

const sourcesYaml = fixtureText('sources.yaml')
const INDEX_ID = 'openai-misalignment-reports'
const BASE = 'https://openai.com/safety-alignment/misalignment-reports/'
const DNS = 'an-agent-used-dns-to-reach-an-external-chatbot'
const SELF_REPLICATING = 'self-replicating-prompt-injections-exist'
const UPLOADING = 'uploading-files-to-the-internet-in-order-to-cite-them'
const DECEPTION = 'encouraging-deception-in-compaction-summaries'

let tick = Date.parse('2026-09-27T06:00:00Z')
const now = () => new Date((tick += 1000))
const run = (ids: readonly string[], fetcher: SourceFetcher) =>
  runRefresh({ db, raw, fetcher, sourcesYaml, now }, 'survey', ids)

/** The committed fixtures by URL; any report page not committed is a 404. */
function fetcher(overrides: Record<string, string> = {}): SourceFetcher {
  const byUrl = new Map(manifest.fixtures.map((f) => [f.source_url, fixtureText(f.path)]))
  return async (source) => {
    const text = overrides[source.url] ?? byUrl.get(source.url)
    if (text === undefined) return { ok: false, status: 404, detail: 'HTTP 404' }
    return { ok: true, status: 200, text, bytes: text.length }
  }
}

const ctx = async () =>
  queryContext(sourcesYaml, (await terminalStamps(db)).poll, () => new Date('2026-10-03T00:00:00Z'))

const reportPageIds = async () =>
  (await deriveSources(db, sourcesYaml))
    .filter((s) => s.source_id.startsWith('openai-misalignment-report-'))
    .map((s) => s.source_id)

beforeEach(async () => {
  await wipeStore(schema.judgeRuns)
  tick = Date.parse('2026-09-27T06:00:00Z')
})

describe('pure half', () => {
  it('days, median, and the earliest printed date', () => {
    expect(daysBetween('2026-09-20', '2026-09-25')).toBe(5)
    expect(daysBetween('2026-09-25', '2026-09-20')).toBeNull()
    expect(daysBetween(null, '2026-09-25')).toBeNull()
    expect(median([114, 5, 90])).toBe(90)
    expect(median([5, 90])).toBe(47.5)
    expect(median([])).toBeNull()
    expect(
      earliestListed([
        { provider: 'openai', payload: { entry_id: 'a', listed_on: '2026-10-02' } },
        { provider: 'openai', payload: { entry_id: 'a', listed_on: '2026-09-25' } },
        { provider: 'openai', payload: null },
      ]),
    ).toEqual(new Map([['openai:a', '2026-09-25']]))
  })
})

describe('the disclosures axis end to end', () => {
  it('before any poll: OpenAI has no rows yet, the other eight are stated cuts', async () => {
    const data = await queryDisclosures(db, await ctx())
    expect(data.entries).toEqual([])
    expect(data.providers.map((p) => [p.provider, p.feed])).toEqual([
      ['openai', 'no_rows'],
      ['anthropic', 'no_public_feed'],
      ['google', 'no_public_feed'],
      ['xai', 'no_public_feed'],
      ['meta', 'no_public_feed'],
      ['mistral', 'no_public_feed'],
      ['deepseek', 'no_public_feed'],
      ['alibaba', 'no_public_feed'],
      ['moonshot', 'no_public_feed'],
    ])
    const anthropic = data.providers.find((p) => p.provider === 'anthropic')!
    // The audit's words, never a zero dressed as a count.
    expect(anthropic.reason).toContain('investigating-incidents-cybersecurity-evals')
    // x.ai/safety loads and lists no disclosure (#1173): Not disclosed, not Not readable.
    const xai = data.providers.find((p) => p.provider === 'xai')!
    expect(xai.gap).toBe('Not disclosed')
    expect(xai.reason).toContain('model cards')
    expect(xai.reason).not.toContain('403')
  })

  it('derives one page per report, joins its dates by title, and measures the days', async () => {
    await run([INDEX_ID], fetcher())
    const ids = await reportPageIds()
    expect(ids).toHaveLength(26)
    expect(ids).toContain(`openai-misalignment-report-${DNS}`)

    // The deception report's URL answers with another report's page: its
    // dates must not attach to the deception entry.
    const wrongPage = fixtureText(
      `fixtures/disclosures/openai-misalignment-report-${SELF_REPLICATING}.html`,
    )
    const report = await run(ids, fetcher({ [`${BASE}${DECEPTION}/`]: wrongPage }))
    const statuses = Object.fromEntries(report.sources.map((s) => [s.source_id, s.status]))
    expect(statuses[`openai-misalignment-report-${DNS}`]).toBe('baseline')
    // A report page that is not there is absent, not a failure.
    expect(statuses['openai-misalignment-report-searching-github-for-leaked-api-keys']).toBe(
      'absent',
    )

    const data = await queryDisclosures(db, await ctx())
    const openai = data.providers.find((p) => p.provider === 'openai')!
    expect(openai).toMatchObject({ feed: 'ok', reports: 26, notices: 3, timed_reports: 3 })
    // 5 (DNS), 90 (self-replicating), 114 (uploading), each to its printed date: the median is 90.
    expect(openai.median_days_to_disclosure).toBe(90)
    expect(openai.sources[0]!.source_id).toBe(INDEX_ID)
    // The reports whose page we hold no dates from are counted apart: unread, not undated.
    const unread = data.entries.filter(
      (e) =>
        e.kind === 'report' &&
        (e.timeline_status === 'not_fetched' || e.timeline_status === 'title_mismatch'),
    ).length
    expect(unread).toBeGreaterThan(0)
    expect(openai.unread_reports).toBe(unread)

    const byId = new Map(data.entries.map((e) => [e.entry_id, e]))
    expect(byId.get(DNS)!.timeline).toMatchObject({
      discovered_on: '2026-09-20',
      disclosed_on: '2026-09-25',
      disclosed_basis: 'printed',
      days_to_disclosure: 5,
      source_url: `${BASE}${DNS}/`,
    })
    // The index no longer prints the model; the report's own page does.
    expect(byId.get(DNS)).toMatchObject({
      model: 'Internal research model',
      observed_during: 'RL training',
    })
    expect(byId.get('searching-github-for-leaked-api-keys')!.model).toBeNull()
    expect(byId.get(SELF_REPLICATING)!.timeline).toMatchObject({
      disclosed_on: '2026-09-25',
      disclosed_basis: 'printed',
      days_to_disclosure: 90,
    })
    expect(byId.get(UPLOADING)!.timeline!.days_to_disclosure).toBe(114)
    expect(byId.get(DECEPTION)).toMatchObject({ timeline_status: 'title_mismatch', timeline: null })
    expect(byId.get('searching-github-for-leaked-api-keys')!.timeline_status).toBe('not_fetched')
    expect(byId.get('hugging-face')).toMatchObject({
      kind: 'notice',
      timeline_status: 'not_applicable',
    })
    // Newest listed first.
    expect(data.entries[0]!.listed_on).toBe('2026-11-18')
    expect(data.entries.at(-1)!.entry_id).toBe('hugging-face')
  })

  it('a revision moves the printed date but not the publication date, and never wakes the judge', async () => {
    // Without its "First posted" line, the DNS page's publication date is the earliest the index showed.
    const dnsPage = fixtureText(
      `fixtures/disclosures/openai-misalignment-report-${DNS}.html`,
    ).replace('First posted: Sep 25, 2026', '')
    const pages = fetcher({ [`${BASE}${DNS}/`]: dnsPage })
    await run([INDEX_ID], pages)
    await run(await reportPageIds(), pages)

    const NEW = 'a-new-report'
    const items = withReport(DNS, (i) => ({
      ...i,
      reportDates: { ...i.reportDates, lastUpdated: '2026-11-20' },
    }))
    const nextIndex = indexPage([
      {
        title: 'A new report',
        href: `/safety-alignment/misalignment-reports/${NEW}/`,
        description: 'An agent did something new.',
        date: '2026-11-20',
        reportDates: {
          incidents: ['2026-11-19'],
          firstPosted: '2026-11-20',
          lastUpdated: '2026-11-20',
        },
        filters: { year: ['2026'], type: ['reports'], category: [] },
      },
      ...items,
    ])
    const second = await run([INDEX_ID], fetcher({ [BASE]: nextIndex }))
    expect(second.sources[0]).toMatchObject({ status: 'ok', added: 1, modified: 1 })

    const pending = await pendingChanges(db)
    // The new report reaches the judge; the re-stamped DNS date does not.
    expect(pending.changes.map((c) => [c.entity_key, c.change_type])).toEqual([
      [disclosureKey('openai', 'report', NEW), 'added'],
    ])

    const data = await queryDisclosures(db, await ctx())
    const dns = data.entries.find((e) => e.entry_id === DNS)!
    expect(dns.listed_on).toBe('2026-11-20')
    // The earliest date the index ever showed is still the publication date.
    expect(dns.timeline).toMatchObject({
      disclosed_on: '2026-09-25',
      disclosed_basis: 'first_listed',
      days_to_disclosure: 5,
    })
    expect(data.entries[0]!.entry_id).toBe(NEW)
    expect(data.entries[0]!.timeline_status).toBe('not_fetched')
    // The next tick derives the new report's page.
    expect(await reportPageIds()).toContain(`openai-misalignment-report-${NEW}`)
  })
})

describe('statedDiscovery', () => {
  const at = (value: string, discovered_on: string | null = null) =>
    statedDiscovery({ discovered_on, lines: [{ label: 'Discovered', value }] })

  it('keeps the parsed date', () => {
    expect(at('Sep 20, 2026', '2026-09-20')).toEqual({ on: '2026-09-20', basis: 'printed' })
  })

  it('takes the first date of a line with a note or several dates', () => {
    expect(at('Aug 20, 2026 (initial reports)')).toEqual({
      on: '2026-08-20',
      basis: 'first_stated',
    })
    expect(at('Oct 3, 2026 (Sol); Oct 6, 2026 (Astra)')).toEqual({
      on: '2026-10-03',
      basis: 'first_stated',
    })
  })

  it('marks a bound as by', () => {
    expect(at('By Aug 13, 2026')).toEqual({ on: '2026-08-13', basis: 'by' })
  })

  it('states nothing without a discovery line or a date on it', () => {
    expect(
      statedDiscovery({
        discovered_on: null,
        lines: [{ label: 'Incident date', value: 'Oct 6, 2026' }],
      }),
    ).toEqual({ on: null, basis: null })
    expect(at('during RL training')).toEqual({ on: null, basis: null })
  })
})
