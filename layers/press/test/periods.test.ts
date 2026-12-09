import { describe, expect, it } from 'vitest'

import { fixtureText } from '#layers/core/test/pipeline/fixtures'
import { comparisonAmount, revenuePeriodKind } from '../server/pipeline/reported/periods'
import {
  filedFigures,
  resolutionsOf,
  scoreReport,
  tallyOf,
} from '../server/utils/terminal-ground-truth'
import { asWritten, seriesOf, spread } from '../server/utils/terminal-reported'
import { periodMaker, REGISTRATION, S1, S1A } from './anthropic-filings'

// What period a press figure covers, and which amounts a headline gives only to
// compare. The headlines are real: production's reported_figures joined to
// reported_articles on 2026-12-07 (fixtures/reported/headlines-2026-12-07.json),
// every reported revenue and run-rate figure for Anthropic, OpenAI's since
// September, and Anthropic's and xAI's valuations from the weeks the audit read.
// The filed rows are Anthropic's, as in ground-truth.test.ts.

type Row = Omit<StoredHeadline, 'outlets'>
const FIXTURE = (
  JSON.parse(fixtureText('fixtures/reported/headlines-2026-12-07.json')) as Row[]
).map((r): StoredHeadline => ({ ...r, outlets: 1 }))
const of = (lab: string, metric: string) =>
  FIXTURE.filter((h) => h.lab === lab && h.metric === metric)
const byTitle = (start: string, amount?: string) => {
  const found = FIXTURE.filter(
    (h) => h.title.startsWith(start) && (!amount || h.amount_text === amount),
  )
  expect(found, start).toHaveLength(1)
  return found[0]!
}

const B4 = '0001628280-26-074944'
const period = periodMaker(
  { ...REGISTRATION, [B4]: { filed: '2026-11-19', form: '424B4' } },
  '12:00',
)
const ROWS: RevenuePeriod[] = [
  ...[S1, S1A, B4].flatMap((a) => [
    period('2024-01-01', '2024-12-31', 386e6, a),
    period('2025-01-01', '2025-12-31', 4585e6, a),
  ]),
  period('2025-01-01', '2025-06-30', 1163e6, S1),
  period('2026-01-01', '2026-06-30', 16286e6, S1),
  ...[S1A, B4].flatMap((a) => [
    period('2025-01-01', '2025-09-30', 2545e6, a),
    period('2026-01-01', '2026-09-30', 33242e6, a),
  ]),
]

const H1_TITLE = "Anthropic's Revenue Surged to $16.3 Billion in the First Half of 2026"

describe('the period a revenue figure covers', () => {
  const kind = (start: string, amount?: string) => revenuePeriodKind(byTitle(start, amount))

  it('reads it from the words beside the amount', () => {
    expect(kind('Anthropic revenue jumps to over $11.5 billion in Q2')).toBe('quarter')
    expect(kind("Anthropic's Groundbreaking Second Quarter Delivers")).toBe('quarter')
    expect(kind("Anthropic's quarterly revenue passed $11.5bn")).toBe('quarter')
    expect(kind(H1_TITLE, '$16.3 Billion')).toBe('half')
    expect(kind('Anthropic Files for Nasdaq IPO After Reporting $16.3 Billion')).toBe('half')
    expect(kind('Anthropic has lost over $100 billion in the first nine months')).toBe('nine-month')
    expect(kind('Anthropic made $4.6 billion in revenue last year')).toBe('annual')
    expect(kind('Anthropic Reportedly Generated $4.6 Billion')).toBe('annual')
    // Run-Rate is in the headline, in the sentence after the figure's.
    expect(kind('Anthropic Says Q3 Revenue Jumped To $16.8 Billion')).toBe('quarter')
    expect(kind('Anthropic Q3 2026 Revenue Jumps 47%')).toBe('quarter')
  })

  it("says nothing when the headline doesn't, a quarterly profit included", () => {
    expect(kind('Anthropic Revenue Reportedly Surges Past $11.5 Billion')).toBeNull()
    expect(kind('Anthropic Reportedly Nears First Quarterly Profit')).toBeNull()
    expect(kind('Anthropic nears first operating profit')).toBeNull()
    expect(kind('OpenAI Revenue at $50 Billion')).toBeNull()
  })

  it('knows an amount given only to compare with', () => {
    const h1 = byTitle(H1_TITLE, '$16.3 Billion').title
    expect(comparisonAmount(h1, '$1.1 Billion')).toBe(true)
    expect(comparisonAmount(h1, '$16.3 Billion')).toBe(false)
    expect(
      comparisonAmount(
        "OpenAI's annualized revenue hits $10 billion, up from $5.5 billion in December 2024",
        '$5.5 billion',
      ),
    ).toBe(true)
    expect(
      comparisonAmount(
        'Anthropic Valuation Climbed From $61.5 Billion to $380 Billion',
        '$61.5 Billion',
      ),
    ).toBe(true)
    expect(
      comparisonAmount(
        'Anthropic Valuation Climbed From $61.5 Billion to $380 Billion',
        '$380 Billion',
      ),
    ).toBe(false)
    // A bare "from" with no "to $Y": the figure itself.
    expect(
      comparisonAmount(
        'Microsoft stock to get boost from $90 billion OpenAI funding valuation',
        '$90 billion',
      ),
    ).toBe(false)
  })
})

describe('labels read as the headline writes them', () => {
  it('drops the year-ago figure and keeps the half-year one', () => {
    const h1 = FIXTURE.filter((h) => h.title.startsWith(H1_TITLE))
    expect(h1.map((h) => h.amount_text).sort()).toEqual(['$1.1 Billion', '$16.3 Billion'])
    expect(asWritten(h1).map((h) => h.amount_text)).toEqual(['$16.3 Billion'])
  })

  it('reads revenue at a run rate reported the same weeks as that run rate', () => {
    const openai = asWritten([...of('openai', 'revenue'), ...of('openai', 'revenue_run_rate')])
    const at50 = openai.filter((h) => h.amount === 50e9)
    expect(at50.length).toBeGreaterThan(2)
    expect(at50.every((h) => h.metric === 'revenue_run_rate')).toBe(true)
    // OpenAI's quarter is still revenue.
    expect(
      openai.find((h) => h.title.startsWith('OpenAI third-quarter revenue soars'))?.metric,
    ).toBe('revenue')
  })
})

describe('scoring against the filings, one kind of period at a time', () => {
  const figures = filedFigures(ROWS)
  const revenue = asWritten(of('anthropic', 'revenue'))
  const scored = revenue.map((h) => scoreReport(h, figures))
  const reportOf = (start: string) => scored.find((s) => s.report.title.startsWith(start))!.report

  it('never compares a quarter with a half-year', () => {
    const q2 = scored.filter(
      (s) => s.report.amount === 11.5e9 && s.report.period_kind === 'quarter',
    )
    expect(q2).toHaveLength(5)
    for (const { report, filed } of q2) {
      expect(report).toMatchObject({
        state: 'mismatch',
        filed_label: 'First half of 2026',
        error_pct: null,
        lead_days: null,
      })
      expect(filed).toBeNull()
    }
  })

  it('never scores a figure that names no period: near within the tolerance, open outside it', () => {
    expect(reportOf('Anthropic nears first operating profit')).toMatchObject({
      state: 'open',
      filed_label: null,
      error_pct: null,
    })
    expect(reportOf('Anthropic Revenue Reportedly Surges Past $11.5 Billion')).toMatchObject({
      state: 'open',
      filed_label: null,
    })
    expect(reportOf('Anthropic Reveals $16.8B Revenue')).toMatchObject({
      state: 'near',
      matched_by: 'nearest',
      filed_label: 'Q3 2026',
      lead_days: null,
    })
  })

  it('scores the half-year headline on $16.3 billion, not the year-ago $1.1 billion', () => {
    const h1 = scored.filter((s) => s.report.title.startsWith(H1_TITLE))
    expect(h1.map((s) => s.report)).toEqual([
      expect.objectContaining({
        amount: 16.3e9,
        state: 'matched',
        filed_label: 'First half of 2026',
      }),
    ])
  })

  it('keeps every mismatch out of the scored set and its medians', () => {
    const resolutions = resolutionsOf('anthropic', scored)
    const reports = resolutions.flatMap((r) => r.reports)
    expect(reports.every((r) => r.state === 'matched' || r.state === 'missed')).toBe(true)
    expect(resolutions.map((r) => r.filed.label)).toEqual(['Q3 2026', 'First half of 2026', '2025'])
    const mismatched = scored.filter((s) => s.report.state === 'mismatch').length
    const tally = tallyOf(resolutions, 0, 0, mismatched)
    expect(tally).toMatchObject({ reports: reports.length, missed: 0, mismatched: 5 })
    expect(tally.median_abs_error_pct!).toBeLessThan(1)
  })
})

describe('the reported series', () => {
  const headlines = asWritten(FIXTURE).map(({ found_at: _f, ...h }) => h)
  const series = seriesOf(headlines)
  const find = (lab: string, metric: string, kind: string | null = null) =>
    series.find((s) => s.lab === lab && s.metric === metric && s.period_kind === kind)

  it('splits revenue by the period it covers and takes no median of revenue that names none', () => {
    expect(
      series
        .filter((s) => s.lab === 'anthropic' && s.metric === 'revenue')
        .map((s) => s.period_kind),
    ).toEqual(['quarter', 'half', 'nine-month', 'annual', null])
    const quarter = find('anthropic', 'revenue', 'quarter')!
    expect(quarter.quarters.every((q) => q.low >= 10e9 && q.high <= 17e9)).toBe(true)
    const unstated = find('anthropic', 'revenue')!
    expect(unstated).toMatchObject({ recent: null, quarters: [] })
    expect(unstated.reports).toBeGreaterThan(0)
  })

  it('leads with the median of the last 30 days, not the newest outlet', () => {
    const valuation = find('anthropic', 'valuation')!
    expect(valuation.latest).toMatchObject({ amount: 2e12, outlet: 'investmentwatchblog.com' })
    expect(valuation.recent).toMatchObject({ median: 1.5e12, to: valuation.latest.published_at })
    expect(valuation.recent!.reports).toBeGreaterThan(20)
    expect(valuation.recent!.from).toBe('2026-10-26T05:00:00.000Z')

    // One report is still one report, and the count says so.
    expect(find('xai', 'valuation')!.recent).toMatchObject({ median: 250e9, reports: 1 })
  })

  it('keeps a far-off report in the median but out of the range', () => {
    expect(spread([1.5e12, 1.5e12, 2e12, 3e12, 14e9, 90e9])).toEqual({
      median: 1.5e12,
      low: 1.5e12,
      high: 3e12,
      reports: 6,
      outside: 2,
    })
    expect(spread([250e9])).toMatchObject({ low: 250e9, high: 250e9, outside: 0 })
  })

  it("shows OpenAI's $50 billion once, as a run rate", () => {
    expect(
      series.filter((s) => s.lab === 'openai' && s.latest.amount === 50e9).map((s) => s.metric),
    ).toEqual(['revenue_run_rate'])
  })
})
