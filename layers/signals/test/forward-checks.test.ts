import { describe, expect, it } from 'vitest'

import { repeatedForwardCalls, sameTitledForwardCalls } from '../server/signals/forward-checks'

const call = (ticker: string, end: string, rule: ForwardRule = 'guidance-bias') => ({
  rule,
  ticker,
  metric: 'revenue' as const,
  period: { start: '2026-09-01', end },
  label: `revenue, period to ${end}`,
})

describe('repeatedForwardCalls', () => {
  it('names a key once with how many calls sit on it', () => {
    const calls = [call('MU', '2026-11-30'), call('DELL', '2026-10-31'), call('MU', '2026-11-30')]
    expect(repeatedForwardCalls(calls)).toEqual(['MU revenue, period to 2026-11-30 ×2'])
  })

  it('passes calls that differ in company, period or rule family', () => {
    const calls = [
      call('MU', '2026-11-30'),
      call('MU', '2027-02-28'),
      call('DELL', '2026-11-30'),
      call('MU', '2026-11-30', 'prints-ratio'),
    ]
    expect(repeatedForwardCalls(calls)).toEqual([])
  })
})

describe('sameTitledForwardCalls', () => {
  // /signals, 2026-12-09: a hand call and a prints call both read "Micron revenue, Q1 FY2027".
  it('passes a hand call beside the prints call on the same period', () => {
    const calls = [call('MU', '2026-11-30', 'hand'), call('MU', '2026-11-30', 'prints-ratio')]
    expect(sameTitledForwardCalls(calls)).toEqual([])
  })

  it('names a title two calls on one company print', () => {
    const calls = [call('MU', '2026-11-30', 'hand'), call('MU', '2026-11-30', 'guidance-bias')]
    expect(sameTitledForwardCalls(calls)).toEqual(['MU revenue, period to 2026-11-30 ×2'])
  })
})
