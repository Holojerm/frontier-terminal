import { describe, expect, it } from 'vitest'

import { alertTotalGaps } from '../shared/utils/alert-checks'

const AS_OF = '2026-12-09T03:24:42.934Z'
const page = (ids: string[], total: number, next_cursor: string | null = null) => ({
  as_of: AS_OF,
  rows: ids.map((id) => ({ id })),
  total,
  next_cursor,
})
const home = (alert_count: number, info_count: number, as_of = AS_OF) => ({
  as_of,
  alert_count,
  info_count,
})

describe('alertTotalGaps', () => {
  it('passes a last page that holds the total, and a first page under it', () => {
    expect(alertTotalGaps(page(['a', 'b'], 2), home(1, 1))).toEqual([])
    expect(alertTotalGaps(page(['a', 'b'], 1314, 'cursor'), home(223, 1091))).toEqual([])
  })

  // /alerts, 2026-12-09: the total counted the repeats the list hides.
  it('flags a total the list does not reach', () => {
    expect(alertTotalGaps(page(['a', 'b'], 3), home(2, 1))).toEqual([
      'total 3, the list holds 2 and ends there',
    ])
  })

  it('flags an alert listed twice and home counts that add up to another total', () => {
    expect(alertTotalGaps(page(['a', 'a'], 10, 'cursor'), home(4, 5))).toEqual([
      '1 alerts listed twice',
      'home counts 4 alerts and 5 minor (9), /alerts totals 10',
    ])
  })

  it('leaves the home counts alone when the two payloads are from different ticks', () => {
    const later = home(4, 5, '2026-12-09T03:54:42.934Z')
    expect(alertTotalGaps(page(['a'], 10, 'cursor'), later)).toEqual([])
  })
})
