import { env } from 'cloudflare:test'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'

import { fixtureText, manifest } from '#layers/core/test/pipeline/fixtures'
import type { SourceFetcher } from '#layers/core/server/utils/pipeline-fetch'
import { newIssueAlert } from '../server/alerts'
import { runCreditReads } from '../server/ingest'
import { dueMonth } from '../server/sweep'
import { ok } from '#layers/core/test/pipeline/harness'

// The credit reader end to end on the committed filings: EDGAR's search (made up here,
// in its own shape) finds the tracked companies' term sheets and CoreWeave's pricing
// releases, and the sweep's month finds three other issuers' term sheets. Every document
// fetch is answered with the filing as fetched on 2026-11-29.

const NOW = new Date('2026-11-05T12:00:00Z')

/** The committed fixture for each archive URL. */
const BY_URL = new Map(
  manifest.fixtures
    .filter((f) => f.path.startsWith('fixtures/credit/'))
    .map((f) => [f.source_url, f.path]),
)
const urlOf = (name: string) =>
  manifest.fixtures.find((f) => f.path === `fixtures/credit/${name}`)!.source_url

/** An EDGAR full-text search hit for an archive URL, as efts.sec.gov shapes one. */
function hit(name: string, form: string, file_type: string, file_date: string, display: string) {
  const m = /edgar\/data\/(\d+)\/(\d{10})(\d{2})(\d{6})\/([^/]+)$/.exec(urlOf(name))!
  const [, cik, a, b, c, file] = m
  return {
    _id: `${a}-${b}-${c}:${file}`,
    _source: {
      ciks: [cik!.padStart(10, '0')],
      display_names: [display],
      form,
      file_type,
      file_date,
    },
  }
}
const answer = (hits: unknown[]) =>
  JSON.stringify({ hits: { total: { value: hits.length }, hits } })

const TERM_SHEETS = answer([
  hit(
    'oracle-fwp-2026-02-02.html',
    'FWP',
    'FWP',
    '2026-02-03',
    'ORACLE CORP  (ORCL)  (CIK 0001341439)',
  ),
  hit(
    'oracle-fwp-2026-11-02.html',
    'FWP',
    'FWP',
    '2026-11-03',
    'ORACLE CORP  (ORCL)  (CIK 0001341439)',
  ),
  hit(
    'meta-fwp-2026-04-30.html',
    'FWP',
    'FWP',
    '2026-04-30',
    'Meta Platforms, Inc.  (META)  (CIK 0001326801)',
  ),
  hit(
    'meta-fwp-2026-11-03.html',
    'FWP',
    'FWP',
    '2026-11-03',
    'Meta Platforms, Inc.  (META)  (CIK 0001326801)',
  ),
  hit(
    'meta-fwp-2026-11-04-eur.html',
    'FWP',
    'FWP',
    '2026-11-04',
    'Meta Platforms, Inc.  (META)  (CIK 0001326801)',
  ),
  hit(
    'nvidia-fwp-2026-06-15.html',
    'FWP',
    'FWP',
    '2026-06-15',
    'NVIDIA CORP  (NVDA)  (CIK 0001045810)',
  ),
])
const RELEASES = answer([
  hit(
    'coreweave-8k-pricing-2025-05-21.html',
    '8-K',
    'EX-99.1',
    '2025-05-21',
    'CoreWeave, Inc.  (CRWV)  (CIK 0001769628)',
  ),
  hit(
    'coreweave-8k-pricing-2026-04-16.html',
    '8-K',
    'EX-99.2',
    '2026-04-21',
    'CoreWeave, Inc.  (CRWV)  (CIK 0001769628)',
  ),
  hit(
    'coreweave-8k-pricing-2026-09-18.html',
    '8-K',
    'EX-99.1',
    '2026-09-22',
    'CoreWeave, Inc.  (CRWV)  (CIK 0001769628)',
  ),
  // The 8-K's own cover is not read: only its press-release exhibits are.
  {
    _id: '0001769628-26-000432:crwv-20260917.htm',
    _source: {
      ciks: ['0001769628'],
      display_names: ['CoreWeave'],
      form: '8-K',
      file_type: '8-K',
      file_date: '2026-09-22',
    },
  },
])
const SWEEP = answer([
  hit(
    'abbvie-fwp-2026-02-25.html',
    'FWP',
    'FWP',
    '2026-11-02',
    'AbbVie Inc.  (ABBV)  (CIK 0001551152)',
  ),
  hit(
    'intel-fwp-2026-04-27.html',
    'FWP',
    'FWP',
    '2026-11-02',
    'INTEL CORP  (INTC)  (CIK 0000050863)',
  ),
  hit(
    'pg-fwp-2026-10-26.html',
    'FWP',
    'FWP',
    '2026-11-02',
    'PROCTER & GAMBLE Co  (PG)  (CIK 0000080424)',
  ),
  // A tracked company's term sheet found by the sweep is kept as tracked, not swept twice.
  hit(
    'oracle-fwp-2026-11-02.html',
    'FWP',
    'FWP',
    '2026-11-03',
    'ORACLE CORP  (ORCL)  (CIK 0001341439)',
  ),
])
const EMPTY = answer([])

const fetched: string[] = []

const fetcher: SourceFetcher = async (source) => {
  fetched.push(source.url)
  const url = source.url
  if (url.startsWith('https://efts.sec.gov/')) {
    if (url.includes('from=')) return ok(EMPTY)
    if (url.includes('forms=FWP&ciks=')) return ok(TERM_SHEETS)
    if (url.includes('forms=8-K,6-K')) return ok(RELEASES)
    if (url.includes('startdt=2026-11-01')) return ok(SWEEP)
    return ok(EMPTY)
  }
  if (url.startsWith('https://home.treasury.gov/')) {
    const year = /rates\.csv\/(\d{4})\//.exec(url)?.[1]
    if (year === '2026' || year === '2025') {
      return ok(fixtureText(`fixtures/credit/treasury-par-curve-${year}.csv`))
    }
    return { ok: false, status: 404, detail: 'HTTP 404' }
  }
  const path = BY_URL.get(url)
  return path ? ok(fixtureText(path)) : { ok: false, status: 404, detail: 'HTTP 404' }
}

const rawStore = { put: async (key: string, body: string) => void (await env.BLOB.put(key, body)) }

beforeEach(async () => {
  fetched.length = 0
  for (const t of [
    schema.creditDocuments,
    schema.debtOfferings,
    schema.debtTranches,
    schema.treasuryParCurve,
    schema.creditSweepMonths,
    schema.alerts,
    schema.changes,
    schema.opsEvents,
  ]) {
    await db.delete(t)
  }
})

const run = (now = NOW) =>
  runCreditReads(db, { raw: rawStore, fetcher, now, trackedPerRun: 50, sweepPerRun: 50 })

// Each test runs a whole read: every fixture filing parsed and stored. The first also pays for the
// worker's cold start, which on a loaded CI runner has gone past vitest's 5 s default.
const READS = { timeout: 30_000 }

describe('the credit reader', READS, () => {
  it('reads the tracked term sheets and releases, the sweep’s month and the curve', async () => {
    const report = await run()
    expect(report.rate_limited).toBe(false)
    expect(report.swept_month).toBe('2026-11')
    expect(report.unsearched).toEqual([])
    expect(report.curve_years).toEqual([2026, 2025])

    const docs = await db.select().from(schema.creditDocuments)
    const status = Object.fromEntries(docs.map((d) => [d.document_id.split(':')[1], d.status]))
    expect(status['d44245dfwp.htm']).toBe('read')
    expect(status['ex991pricing.htm']).toBe('not-debt')
    expect(status['crwv-20260917.htm']).toBeUndefined()
    // Oracle's November sheet is one tracked document, though both searches found it.
    expect(docs.filter((d) => d.document_id.endsWith('d87441dfwp.htm'))).toHaveLength(1)
    expect(docs.find((d) => d.document_id.endsWith('d87441dfwp.htm'))?.scope).toBe('tracked')
    expect(docs.filter((d) => d.scope === 'sweep')).toHaveLength(3)

    const offerings = await db.select().from(schema.debtOfferings)
    const oracle = offerings.filter((o) => o.ticker === 'ORCL')
    expect(oracle.map((o) => o.trade_date).sort()).toEqual(['2026-02-02', '2026-11-02'])
    expect(offerings.find((o) => o.issuer === 'INTEL CORP')).toMatchObject({
      scope: 'sweep',
      ticker: null,
      rating_notch: 9,
    })

    // The raw filing is in R2 under the offering's key.
    const o = oracle[0]!
    expect(await env.BLOB.get(o.raw_key)).not.toBe(null)
  })

  it('derives CoreWeave’s spread from its coupon only for a note sold at par', async () => {
    await run()
    const notes = await db
      .select()
      .from(schema.debtTranches)
      .where(eq(schema.debtTranches.ticker, 'CRWV'))
    const may = notes.find((n) => n.trade_date === '2025-05-21')!
    expect(may).toMatchObject({ coupon: 9.25, spread_basis: 'derived', benchmark_kind: 'treasury' })
    // 9.25% less the par yield near five years on 2025-05-21.
    expect(may.spread_bp).toBe(Math.round((9.25 - may.benchmark_yield!) * 100))
    expect(may.benchmark_yield!).toBeGreaterThan(3.5)
    expect(may.benchmark_yield!).toBeLessThan(5)
    const addOn = notes.find((n) => n.trade_date === '2026-04-16')!
    expect(addOn).toMatchObject({ price_to_public: 102, spread_bp: null, spread_basis: null })
  })

  it('alerts on Oracle’s November deal against February, critical, and Meta’s, notable', async () => {
    const report = await run()
    expect(report.alerts).toBe(2)
    const alerts = await db.select().from(schema.alerts)
    const oracle = alerts.find((a) => a.headline.startsWith('Oracle'))!
    expect(oracle.severity).toBe('critical')
    expect(oracle.rule).toBe('new-issue-floor')
    // The larger of the two moves: 145bp to 310bp at 10 years (115bp to 275bp at five).
    expect(oracle.headline).toBe(
      'Oracle prices 10-year notes at T+310, 165bp wider than in Feb 2026',
    )
    expect(oracle.explanation).toContain(
      'At 5 years its spread over Treasuries was 275bp, against 115bp on Feb 2, 2026.',
    )
    expect(oracle.explanation).toContain('S&P BBB to BBB-')
    const meta = alerts.find((a) => a.headline.startsWith('Meta'))!
    expect(meta.severity).toBe('notable')
    expect(meta.headline).toBe('Meta prices 10-year notes at T+160, 70bp wider than in Apr 2026')

    // A second run writes nothing twice.
    expect((await run()).alerts).toBe(0)
    expect(await db.select().from(schema.alerts)).toHaveLength(2)
  })

  it('stays quiet on a deal more than a fortnight old', async () => {
    await run()
    const [oracle] = await db
      .select()
      .from(schema.debtOfferings)
      .where(eq(schema.debtOfferings.trade_date, '2026-11-02'))
    expect(await newIssueAlert(db, oracle!, new Date('2026-12-01T00:00:00Z'))).toBe(null)
  })

  it('stops on a SEC 429 and spools one ops event', async () => {
    const limited: SourceFetcher = async () => ({ ok: false, status: 429, detail: 'HTTP 429' })
    const report = await runCreditReads(db, { raw: rawStore, fetcher: limited, now: NOW })
    expect(report.rate_limited).toBe(true)
    const events = await db.select().from(schema.opsEvents)
    expect(events.filter((e) => e.kind === 'credit_read_failed')).toHaveLength(1)
  })
})

describe('the sweep’s months', () => {
  it('searches this month first, then back from last month', async () => {
    expect(await dueMonth(db, NOW)).toBe('2026-11')
    await db.insert(schema.creditSweepMonths).values({
      month: '2026-11',
      searched_at: NOW.toISOString(),
      hits: 3,
      status: 'open',
    })
    // Last month ended within the week, so it is still open and due.
    expect(await dueMonth(db, NOW)).toBe('2026-10')
  })
})
