import { describe, expect, it } from 'vitest'

import { STALE_REPORT_INTERVAL_MS, staleReporter } from '../server/utils/stale-report'

describe('staleReporter', () => {
  it('writes the first stale answer, then one row per window with the count since', async () => {
    const rows: string[] = []
    let now = 1_000
    const reports = staleReporter(
      async (detail) => {
        rows.push(detail)
      },
      () => now,
    )

    await reports.note('credit', 'D1 DB is overloaded')?.()
    expect(rows).toEqual([
      '1 answered from the last good payload, newest credit: D1 DB is overloaded',
    ])

    // The rest of the burst is counted, not written.
    expect(reports.note('revenue', 'overloaded')).toBeNull()
    expect(reports.note('alerts', 'overloaded')).toBeNull()

    now += STALE_REPORT_INTERVAL_MS
    await reports.note('pay', 'overloaded')?.()
    expect(rows[1]).toBe('3 answered from the last good payload, newest pay: overloaded')
  })
})
