import { describe, expect, it } from 'vitest'

import { payComparisonDate } from '../shared/utils/pay'

describe('payComparisonDate', () => {
  it('has no comparison until a reading is a week older than the newest', () => {
    // The day before compares today against an unchanged band set: 0% on every row.
    expect(payComparisonDate(['2026-12-07', '2026-12-08'], '2026-12-08')).toBeNull()
    expect(payComparisonDate(['2026-12-08'], '2026-12-08')).toBeNull()
    expect(payComparisonDate(['2026-12-02', '2026-12-08'], '2026-12-08')).toBeNull()
  })

  it('compares with the newest reading at least 7 days before', () => {
    const dates = ['2026-11-20', '2026-11-28', '2026-12-01', '2026-12-05', '2026-12-08']
    expect(payComparisonDate(dates, '2026-12-08')).toBe('2026-12-01')
    expect(payComparisonDate(['2026-11-20', '2026-12-08'], '2026-12-08')).toBe('2026-11-20')
  })
})
