import { describe, expect, it } from 'vitest'

import type { FiledEquitySale } from '#layers/companies/server/utils/terminal-prospectus'
import type { StoredHeadline } from '../server/utils/terminal-reported'
import { roundCheck } from '../server/utils/terminal-ground-truth'
import {
  ROUND_GAP_DAYS,
  SALE_WINDOW_DAYS,
  TALKS_DAYS,
  roundsOf,
  scoreRounds,
} from '../server/utils/terminal-reported-rounds'

let n = 0
const head = (
  over: Partial<StoredHeadline> & Pick<StoredHeadline, 'amount' | 'published_at'>,
): StoredHeadline => {
  const url = over.url ?? `https://news.example/${++n}`
  return {
    lab: 'openai',
    metric: 'funding',
    basis: 'reported',
    currency: 'USD',
    amount_text: `$${over.amount / 1e9} billion`,
    period: null,
    title: 'A headline',
    outlet: 'news.example',
    outlets: 1,
    source_url: url,
    fetched_at: over.published_at,
    found_at: over.published_at,
    ...over,
    url,
  }
}

const day = (d: number) => new Date(Date.UTC(2026, 0, 1) + d * 86_400_000).toISOString()

describe('the rounds the press reported', () => {
  it('groups headlines of about one size within weeks into a round, unconfirmed', () => {
    const { rounds, singles } = roundsOf([
      head({ amount: 40e9, published_at: day(0), outlet: 'first.example' }),
      head({ amount: 41e9, published_at: day(3) }),
      head({ amount: 38e9, published_at: day(20) }),
    ])
    expect(singles).toBe(0)
    expect(rounds).toHaveLength(1)
    expect(rounds[0]).toMatchObject({
      lab: 'openai',
      amount: 40e9,
      low: 38e9,
      high: 41e9,
      reports: 3,
      first_reported: day(0),
      last_reported: day(20),
      confirmed: false,
      valuation: null,
      in_talks_from: null,
    })
    expect(rounds[0]!.first.outlet).toBe('first.example')
    expect(rounds[0]!.first).not.toHaveProperty('found_at')
  })

  it('opens a new round for another size, another lab, or after the gap', () => {
    const { rounds, singles } = roundsOf([
      head({ amount: 10e9, published_at: day(0) }),
      head({ amount: 10e9, published_at: day(1) }),
      head({ amount: 30e9, published_at: day(2) }),
      head({ amount: 30e9, published_at: day(3) }),
      head({ amount: 10e9, published_at: day(4), lab: 'anthropic' }),
      head({ amount: 10e9, published_at: day(5), lab: 'anthropic' }),
      head({ amount: 10e9, published_at: day(1 + ROUND_GAP_DAYS + 1) }),
    ])
    expect(rounds.map((r) => [r.lab, r.amount, r.reports])).toEqual([
      ['anthropic', 10e9, 2],
      ['openai', 30e9, 2],
      ['openai', 10e9, 2],
    ])
    expect(singles).toBe(1)
  })

  it('counts one outlet’s figure alone, and copies of one headline once', () => {
    const url = 'https://news.example/same'
    const { rounds, singles } = roundsOf([
      head({ amount: 5e9, published_at: day(0), url }),
      head({ amount: 5e9, published_at: day(1), url }),
    ])
    expect(rounds).toEqual([])
    expect(singles).toBe(1)
  })

  it('takes the valuation its own headlines state, and the talks that came before', () => {
    const a = 'https://news.example/a'
    const b = 'https://news.example/b'
    const { rounds } = roundsOf([
      head({ amount: 6e9, published_at: day(TALKS_DAYS - 30), basis: 'sought' }),
      head({ amount: 6e9, published_at: day(0), basis: 'sought' }),
      head({ amount: 6e9, published_at: day(TALKS_DAYS + 5), url: a }),
      head({ amount: 300e9, published_at: day(TALKS_DAYS + 5), url: a, metric: 'valuation' }),
      head({ amount: 6.2e9, published_at: day(TALKS_DAYS + 6), url: b }),
      head({ amount: 500e9, published_at: day(TALKS_DAYS + 6), metric: 'valuation' }),
    ])
    expect(rounds).toHaveLength(1)
    expect(rounds[0]!.valuation).toBe(300e9)
    expect(rounds[0]!.in_talks_from).toBe(day(TALKS_DAYS - 30))
  })

  it('reads no talks, forecasts or other figures as a round', () => {
    const { rounds, singles } = roundsOf([
      head({ amount: 5e9, published_at: day(0), basis: 'sought' }),
      head({ amount: 5e9, published_at: day(1), basis: 'sought' }),
      head({ amount: 5e9, published_at: day(0), metric: 'revenue' }),
      head({ amount: 5e9, published_at: day(1), metric: 'revenue' }),
    ])
    expect(rounds).toEqual([])
    expect(singles).toBe(0)
  })
})

const sale = (
  over: Partial<FiledEquitySale> & Pick<FiledEquitySale, 'amount'>,
): FiledEquitySale => ({
  lab: 'anthropic',
  kind: 'sale',
  series: ['G-1', 'G-2'],
  start: '2026-01-01',
  end: '2026-02-28',
  approximate: false,
  statement: 'From January 2026 to February 2026, we sold shares of Series G-1 and G-2.',
  accession_no: '0001234567-26-000001',
  form: 'S-1/A',
  filed: '2026-11-20',
  first_filed: '2026-11-02',
  filing_url: 'https://www.sec.gov/Archives/edgar/data/1/000123456726000001/',
  source_url: 'https://www.sec.gov/Archives/edgar/data/1/s1a.htm',
  fetched_at: '2026-11-20T12:00:00Z',
  ...over,
})

const anthropicRound = (amounts: number[], from = 30) =>
  roundsOf(
    amounts.map((amount, i) => head({ lab: 'anthropic', amount, published_at: day(from + i) })),
  )

describe('a reported round against the sales a lab files', () => {
  it('is confirmed by the nearest filed sale within the tolerance, quoting it', () => {
    const { rounds } = anthropicRound([30e9, 30e9])
    const [r] = scoreRounds(
      rounds,
      [sale({ amount: 30.2e9 }), sale({ amount: 23.5e9, series: ['G-1'] })],
      5,
    )
    expect(r!.confirmed).toBe(true)
    expect(r!.filed).toMatchObject({ state: 'confirmed', series: ['G-1', 'G-2'], amount: 30.2e9 })
    expect(r!.filed!.error_pct).toBeCloseTo(-0.66, 2)
    expect(r!.filed!.lead_days).toBeGreaterThan(0)
    expect(r!.filed!.statement).toContain('Series G-1 and G-2')
  })

  it('differs when the nearest sale is within the round factor but outside the tolerance', () => {
    const { rounds } = anthropicRound([26e9, 26e9])
    const [r] = scoreRounds(rounds, [sale({ amount: 30.2e9 })], 5)
    expect(r!.confirmed).toBe(false)
    expect(r!.filed!.state).toBe('differs')
  })

  it('never matches a conversion, another lab, a far size, or months outside the window', () => {
    const { rounds } = anthropicRound([30e9, 30e9])
    const far = new Date(Date.parse('2026-02-28T00:00:00Z') + (SALE_WINDOW_DAYS + 40) * 86_400_000)
    const scored = scoreRounds(
      rounds,
      [
        sale({ amount: 30e9, kind: 'conversion' }),
        sale({ amount: 30e9, lab: 'openai' }),
        sale({ amount: 60e9 }),
        sale({ amount: 30e9, start: far.toISOString().slice(0, 10), end: '2026-12-31' }),
      ],
      5,
    )
    expect(scored[0]!.filed).toBeNull()
    expect(scored[0]!.confirmed).toBe(false)
  })

  it('leaves a euro round alone: no filing states one', () => {
    const { rounds } = roundsOf([
      head({ lab: 'mistral', currency: 'EUR', amount: 1.7e9, published_at: day(30) }),
      head({ lab: 'mistral', currency: 'EUR', amount: 1.7e9, published_at: day(31) }),
    ])
    expect(scoreRounds(rounds, [sale({ amount: 1.7e9, lab: 'mistral' })], 5)[0]!.filed).toBeNull()
  })

  it('marks a round first reported after a filing stated the sale as restated', () => {
    const { rounds } = anthropicRound([30e9, 30e9], 400)
    const [r] = scoreRounds(
      rounds,
      [sale({ amount: 30.2e9, start: '2027-01-01', end: '2027-02-28', first_filed: '2026-12-01' })],
      5,
    )
    expect(r!.filed!.state).toBe('restated')
    expect(r!.confirmed).toBe(false)
  })

  it('takes a checked round out of waiting and tallies it on the ground truth', () => {
    const heads = [
      head({ lab: 'anthropic', amount: 30e9, published_at: day(30) }),
      head({ lab: 'anthropic', amount: 30e9, published_at: day(31) }),
      head({ lab: 'openai', amount: 40e9, published_at: day(32) }),
      head({ lab: 'openai', amount: 40e9, published_at: day(33) }),
    ]
    const { payload, urls } = roundCheck(heads, [sale({ amount: 30.2e9 })], ['anthropic'])
    expect(payload.checked.map((r) => r.lab)).toEqual(['anthropic'])
    expect(payload.tally).toMatchObject({
      rounds: 2,
      checked: 1,
      confirmed: 1,
      differs: 0,
      restated: 0,
      unfiled: 1,
    })
    expect(payload.tally.median_abs_error_pct).toBeCloseTo(0.66, 2)
    expect([...urls].sort()).toEqual([heads[0]!.url, heads[1]!.url].sort())
  })
})
