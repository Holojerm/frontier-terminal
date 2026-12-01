// The release_surprise and guidance_revision loaders against the real tables:
// guidance_resolutions joined to its guidance, and filed_guidance call on
// call, dated by the earnings filings in call_documents.

import { describe, expect, it } from 'vitest'

import sourcesYaml from '~~/sources.yaml?raw'
import { createLoader } from '../server/signals/sources'

const STAMP = { source_url: 'https://example.test/x', fetched_at: '2026-11-21T00:00:00Z' }

/** Six quarters from Q1 2025: end, the earnings 8-K five weeks on, the 10-Q a week later. */
const QUARTERS = [
  ['2025-01-01', '2025-03-31', '2025-05-05', '2025-05-12'],
  ['2025-04-01', '2025-06-30', '2025-08-05', '2025-08-12'],
  ['2025-07-01', '2025-09-30', '2025-11-05', '2025-11-12'],
  ['2025-10-01', '2025-12-31', '2026-02-05', '2026-02-12'],
  ['2026-01-01', '2026-03-31', '2026-05-05', '2026-05-12'],
  ['2026-04-01', '2026-06-30', '2026-08-05', '2026-08-12'],
] as const
const ERRORS = [0.03, 0.03, 0.03, 0.03, 0.05, 0.01]

describe('the pooled release loaders', () => {
  it('read revenue guidance, date it at the earnings filing and leave other metrics and tickers out', async () => {
    for (const [i, [start, end, release, filed]] of QUARTERS.entries()) {
      for (const [ticker, metric] of [
        ['NVDA', 'revenue'],
        ['NVDA', 'capex'],
        ['AMD', 'revenue'],
      ] as const) {
        const id = `${ticker}-${metric}-${i}`
        await db.insert(schema.filedGuidance).values({
          id,
          ticker,
          cik: '1',
          accession_no: `g-${id}`,
          filed: i > 0 ? QUARTERS[i - 1]![2] : '2025-02-05',
          fiscal_year: 2025,
          fiscal_quarter: (i % 4) + 1,
          low: 100,
          high: 100,
          sentence: 'x',
          raw_key: 'x',
          first_seen_at: STAMP.fetched_at,
          metric,
          period_start: start,
          period_end: end,
          ...STAMP,
        })
        await db.insert(schema.guidanceResolutions).values({
          id: `r-${id}`,
          guidance_id: id,
          ticker,
          metric,
          actual: 100 * (1 + ERRORS[i]!),
          guided_mid: 100,
          error_share: ERRORS[i]!,
          state: 'above',
          concept: 'Revenues',
          form: '10-Q',
          filed,
          accession_no: `a-${id}`,
          first_seen_at: STAMP.fetched_at,
          ...STAMP,
        })
      }
      // Two exhibits of one 8-K: one release day.
      for (const n of [1, 2]) {
        await db.insert(schema.callDocuments).values({
          id: `doc-${i}-${n}`,
          ticker: 'NVDA',
          call_date: release,
          period_label: 'Q',
          fiscal_year: 2025,
          fiscal_quarter: (i % 4) + 1,
          // 16:05 or 17:05 Eastern: after the close either way.
          accepted_at: `${release}T21:05:00.000Z`,
          kind: 'exhibit',
          url: `https://example.test/${i}/${n}`,
          status: 'read',
          first_seen_at: STAMP.fetched_at,
          ...STAMP,
        })
      }
    }
    const ctx = queryContext(sourcesYaml, null, () => new Date('2026-11-21T07:10:00Z'))
    const load = createLoader({ db, ctx })
    const loaded = await load({
      kind: 'release_surprise',
      metric: 'revenue',
      tickers: ['NVDA'],
      entry: 'before',
    })
    expect(loaded.kind).toBe('pooled')
    if (loaded.kind !== 'pooled') return
    expect(loaded.events.map((e) => [e.date, e.ticker])).toEqual([
      ['2026-05-05', 'NVDA'],
      ['2026-08-05', 'NVDA'],
    ])
    expect(loaded.events[0]!.value).toBeCloseTo(0.02)
    expect(loaded.events[1]!.value).toBeCloseTo(-0.02)

    // Timed: the same events on the session after each after-close filing.
    const timed = await load({
      kind: 'release_surprise',
      metric: 'revenue',
      tickers: ['NVDA'],
      entry: 'before',
      timed: true,
      benchmark: 'universe',
    })
    expect(timed.kind === 'pooled' && timed.events.map((e) => e.date)).toEqual([
      '2026-05-06',
      '2026-08-06',
    ])

    // The year's revenue, guided on three calls running: raised, then cut.
    for (const [i, mid] of [
      [3, 1000],
      [4, 1100],
      [5, 990],
    ] as const) {
      await db.insert(schema.filedGuidance).values({
        id: `fy-${i}`,
        ticker: 'NVDA',
        cik: '1',
        accession_no: `fy-${i}`,
        filed: QUARTERS[i]![2],
        fiscal_year: 2026,
        low: mid,
        high: mid,
        sentence: 'x',
        raw_key: 'x',
        first_seen_at: STAMP.fetched_at,
        metric: 'revenue',
        bound: 'about',
        period_start: '2026-01-01',
        period_end: '2026-12-31',
        ...STAMP,
      })
    }
    const revised = await load({
      kind: 'guidance_revision',
      metric: 'revenue',
      tickers: ['NVDA'],
      entry: 'before',
      benchmark: 'universe',
    })
    expect(revised.kind).toBe('pooled')
    if (revised.kind !== 'pooled') return
    expect(revised.events.map((e) => [e.date, e.ticker])).toEqual([
      ['2026-05-06', 'NVDA'],
      ['2026-08-06', 'NVDA'],
    ])
    expect(revised.events[0]!.value).toBeCloseTo(0.1)
    expect(revised.events[1]!.value).toBeCloseTo(-0.1)
  })
})
