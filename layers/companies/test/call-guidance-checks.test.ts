import { describe, expect, it } from 'vitest'

import { unreadableGuidanceRanges } from '../shared/utils/call-guidance-checks'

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
  // Fabrinet on /ground-truth, 2026-12-09: "$1.4B to $1.4B".
  it('flags a range whose two ends print alike', () => {
    expect(unreadableGuidanceRanges([guided(1.375e9, 1.425e9)])).toEqual([
      'FN 2026-11-03 Revenue: prints "$1.4B to $1.4B"',
    ])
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
