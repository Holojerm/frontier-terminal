import { describe, expect, it } from 'vitest'

import type { StoredHeadline } from '../server/utils/terminal-reported'
import { ROUND_GAP_DAYS, TALKS_DAYS, roundsOf } from '../server/utils/terminal-reported-rounds'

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
