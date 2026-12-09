import { describe, expect, it } from 'vitest'

import {
  disagreeingGuidance,
  pointScoredBounds,
  unreadableGuidanceRanges,
} from '../shared/utils/call-guidance-checks'

const guided = (low: number, high: number, bound: CallBound = 'range') => ({
  ticker: 'FN',
  call_date: '2026-11-03',
  metric: 'revenue' as const,
  segment: null,
  bound,
  low,
  high,
  unit: 'USD' as const,
})

describe('unreadableGuidanceRanges', () => {
  // Fabrinet on /ground-truth, 2026-12-09: "$1.4B to $1.4B". A guide now prints to the
  // million (callGuided), so only ends under a million apart still print alike.
  it('flags a range whose two ends print alike', () => {
    expect(unreadableGuidanceRanges([guided(1.3751e9, 1.3754e9)])).toEqual([
      'FN 2026-11-03 Revenue: prints "$1.375B to $1.375B"',
    ])
    expect(unreadableGuidanceRanges([guided(1.375e9, 1.425e9)])).toEqual([])
  })

  it('flags a range that runs backwards', () => {
    expect(unreadableGuidanceRanges([guided(2e9, 1e9)])).toEqual([
      'FN 2026-11-03 Revenue: low 2000000000 above high 1000000000',
    ])
  })

  it('passes a point figure and a range with two figures', () => {
    expect(unreadableGuidanceRanges([guided(33e9, 33e9, 'at_least'), guided(64e9, 72e9)])).toEqual(
      [],
    )
  })
})

const line = (
  low: number,
  high: number,
  bound: CallBound,
  over: Partial<{ period: string; state: CallState; quote: string; unit: CallUnit }> = {},
) => ({
  ...guided(low, high, bound),
  basis: null,
  period: 'FY2027',
  state: 'met' as CallState,
  quote: '',
  ...over,
})

describe('disagreeingGuidance', () => {
  // Super Micro, 2026-12-09: "from a range of $26 billion to $30 billion to a new range of
  // $23.5 billion to $25 billion" left both ranges scored.
  it('flags one call giving a line of a period two figures', () => {
    const calls = [line(26e9, 30e9, 'range'), line(23.5e9, 25e9, 'range')]
    expect(disagreeingGuidance(calls)).toEqual([
      'FN 2026-11-03 Revenue, FY2027: $26B to $30B and $23.5B to $25B',
    ])
  })

  it('passes the same figure said twice, and figures for different periods', () => {
    const calls = [
      line(26e9, 30e9, 'range'),
      line(26e9, 30e9, 'range'),
      line(6e9, 7e9, 'range', { period: 'Q2 FY2027' }),
    ]
    expect(disagreeingGuidance(calls)).toEqual([])
  })
})

describe('pointScoredBounds', () => {
  it('flags a floor the filed figure cleared scored above, and a ceiling scored below', () => {
    const calls = [
      line(33e9, 33e9, 'at_least', { state: 'above' }),
      line(40, 40, 'at_most', { state: 'below', unit: 'percent' }),
    ]
    expect(pointScoredBounds(calls)).toEqual([
      'FN 2026-11-03 Revenue: "At least $33B" scored above',
      'FN 2026-11-03 Revenue: "At most 40%" scored below',
    ])
  })

  // "I expect at least $33B in total revenue" was stored as about $33B.
  it('flags a quote that states the figure as a floor when the bound was dropped', () => {
    const quote = 'I expect at least $33 billion in total revenue for the year.'
    expect(pointScoredBounds([line(33e9, 33e9, 'about', { quote })])).toEqual([
      'FN 2026-11-03 Revenue: the quote states $33B as a floor, stored as about',
    ])
  })

  it('passes a kept bound, and a floor in the quote on another figure or unit', () => {
    const calls = [
      line(33e9, 33e9, 'at_least', { quote: 'at least $33 billion', state: 'met' }),
      line(3e9, 3e9, 'about', { quote: 'growth to exceed 60%, with about $3 billion in the year' }),
      line(60, 60, 'about', { unit: 'percent', quote: 'more than $60 million, a margin of 60%' }),
    ]
    expect(pointScoredBounds(calls)).toEqual([])
  })
})
