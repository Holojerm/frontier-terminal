import { describe, expect, it } from 'vitest'

import { FORWARD_CALLS } from '../server/signals/forward-calls'
import { PRINT_RULES } from '../server/signals/forward-filers'
import {
  FORWARD_MIN_CALLS,
  forwardFamily,
  forwardScoreboard,
} from '../shared/utils/forward-scoreboard'
import type { ForwardCallView } from '../shared/utils/signals'

const kind = (method: string, control = false) => forwardFamily({ method, control })

describe('what a forward method rests on', () => {
  it('reads each wording the calls use', () => {
    expect(kind('Guidance from the 2026-11-03 call')).toBe('guidance')
    expect(kind('Guidance from the 2026-04-28 call less the quarters filed')).toBe('guidance')
    expect(kind('2026 guidance of $180–190B less the first nine months')).toBe('guidance')
    expect(kind('Q4 guidance from the 2026-05-07 call')).toBe('guidance')
    expect(kind('Guidance adjusted by AMD’s median guidance error (3.4%, n = 8)')).toBe(
      'guidance_own',
    )
    expect(
      kind('Guidance adjusted by every company’s median revenue guidance error (2.7%, n = 161)'),
    ).toBe('guidance_pooled')
    expect(kind('Korea’s chip exports times the median ratio of the last 4 quarters')).toBe(
      'outside',
    )
    expect(kind('A year earlier grown as Korea’s chip exports grew on the year')).toBe('outside')
    expect(kind('Q4 FY2026 grown at TSMC’s October revenue growth on the year')).toBe('outside')
    expect(kind('Ramp AI Index')).toBe('outside')
    expect(kind('@anthropic-ai/sdk npm downloads')).toBe('outside')
    expect(kind('Last quarter, held flat')).toBe('own_history')
    expect(kind('A year earlier, grown at the last quarter’s rate on the year')).toBe('own_history')
    expect(kind('Q4 FY2026 grown at Q2 FY2027’s rate on the year')).toBe('own_history')
    expect(kind('Q2 FY2027 grown two quarters at its own rate on the quarter')).toBe('own_history')
    expect(kind('First half, doubled')).toBe('own_history')
    // A control is a control whatever it reads.
    expect(kind('openai npm downloads', true)).toBe('control')
    expect(kind('Something new')).toBe('other')
  })

  it('places the wordings the daily rules write, for every print series', () => {
    // forward-rules.ts: a wording changed there has to change here and in forwardFamily.
    for (const { name } of PRINT_RULES) {
      for (const wording of [
        `${name} times the median ratio of the last 4 quarters`,
        `${name} times last quarter’s ratio`,
        `Last quarter grown as ${name} grew on the quarter`,
        `A year earlier grown as ${name} grew on the year`,
      ]) {
        expect(kind(wording), wording).toBe('outside')
      }
    }
    expect(kind('Guidance from the 2026-11-12 call less the quarters filed')).toBe('guidance')
    expect(kind('Guidance adjusted by CRWV’s median guidance error (+4.0%, n = 2)')).toBe(
      'guidance_own',
    )
    expect(
      kind('Guidance adjusted by every company’s median revenue guidance error (+2.1%, n = 40)'),
    ).toBe('guidance_pooled')
    expect(kind('The year before, held flat')).toBe('own_history')
  })

  it('places every method of every registered call', () => {
    for (const call of FORWARD_CALLS) {
      for (const m of call.methods) {
        expect(forwardFamily(m), `${call.id}: ${m.method}`).not.toBe('other')
      }
    }
  })
})

/** A call with one method per (wording, error); error null leaves the call open. */
function call(
  id: string,
  methods: [method: string, error: number | null, control?: boolean][],
  over: Partial<ForwardCallView> = {},
): ForwardCallView {
  const settled = methods.some(([, e]) => e !== null)
  return {
    id,
    rule: 'hand',
    kind: 'forecast',
    ticker: 'NVDA',
    metric: 'revenue',
    fiscal_year: 2026,
    fiscal_quarter: 4,
    period: { start: '2026-10-01', end: '2026-12-31' },
    label: id,
    resolves_from: 'us-gaap:Revenues',
    inputs: [],
    note: '',
    recorded: '2026-11-21',
    unit: 'USD',
    methods: methods.map(([method, error_pct, control]) => ({
      method,
      value: 100,
      low: null,
      high: null,
      control: control ?? false,
      error_pct,
      in_range: null,
    })),
    actual: settled
      ? { value: 100, filed: '2027-02-01', form: '10-K', filing_url: 'x', in_range: id !== 'c0' }
      : null,
    ...over,
  }
}

const GUIDE = 'Guidance from the 2026-11-03 call'
const FLAT = 'Last quarter, held flat'
const GROWN = 'Last quarter grown at the last 4 quarters’ average rate'
const KOREA = 'Korea’s chip exports times last quarter’s ratio'

describe('the forward scoreboard', () => {
  it('has nothing to score before a call settles, and still lists what is open', () => {
    const board = forwardScoreboard([
      call('a', [
        [GUIDE, null],
        [FLAT, null],
      ]),
    ])
    expect(board).toMatchObject({ settled: 0, open: 1, in_range: 0, min_calls: FORWARD_MIN_CALLS })
    expect(board.rows.map((r) => [r.family, r.settled, r.open])).toEqual([
      ['guidance', 0, 1],
      ['own_history', 0, 1],
    ])
    expect(board.rows.every((r) => r.median_abs_error_pct === null)).toBe(true)
  })

  it('counts a call once per kind, by the median of its methods of that kind', () => {
    // Guidance is 1% off in every call. Two baselines a call, 4% and 8% off: 6% for the call.
    const calls = Array.from({ length: FORWARD_MIN_CALLS }, (_, i) =>
      call(`c${i}`, [
        [GUIDE, i % 2 ? 1 : -1],
        [FLAT, -4],
        [GROWN, 8],
      ]),
    )
    const board = forwardScoreboard(calls)
    expect(board.settled).toBe(FORWARD_MIN_CALLS)
    // c0's actual fell outside its range.
    expect(board.in_range).toBe(FORWARD_MIN_CALLS - 1)
    const [guide, own] = board.rows
    expect(guide).toMatchObject({ family: 'guidance', settled: 5, median_abs_error_pct: 1 })
    expect(guide!.closer_than_own_history).toEqual({ wins: 5, calls: 5 })
    expect(own).toMatchObject({ family: 'own_history', settled: 5, median_abs_error_pct: 6 })
    expect(own!.closer_than_own_history).toBeNull()
  })

  it('gives no number under the minimum, and compares only calls that ran both kinds', () => {
    const calls = [
      ...Array.from({ length: FORWARD_MIN_CALLS }, (_, i) =>
        call(`g${i}`, [
          [GUIDE, 2],
          [FLAT, i < 2 ? 1 : 5],
        ]),
      ),
      // Korea ran on two calls only, one of them without a baseline.
      call('k1', [
        [KOREA, 3],
        [FLAT, 9],
      ]),
      call('k2', [[KOREA, 3]]),
      // A calibration call is left out whatever it scored.
      call(
        'cal',
        [
          [GUIDE, 50],
          [FLAT, 50],
        ],
        { kind: 'calibration' },
      ),
      // A control is its own kind.
      call('ctl', [
        ['openai npm downloads', 40, true],
        [FLAT, 2],
      ]),
    ]
    const board = forwardScoreboard(calls)
    expect(board.settled).toBe(8)
    const by = Object.fromEntries(board.rows.map((r) => [r.family, r]))
    expect(by.guidance!.median_abs_error_pct).toBe(2)
    // Closer than the baseline on the three calls where the baseline was 5% off.
    expect(by.guidance!.closer_than_own_history).toEqual({ wins: 3, calls: 5 })
    expect(by.outside).toMatchObject({ settled: 2, median_abs_error_pct: null })
    expect(by.outside!.closer_than_own_history).toBeNull()
    expect(by.control).toMatchObject({ settled: 1, median_abs_error_pct: null })
    expect(by.own_history!.settled).toBe(7)
  })
})
