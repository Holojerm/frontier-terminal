import { describe, expect, it } from 'vitest'

import { unmarkedClaimSteps } from '../shared/utils/claim-checks'

const claim = (
  format: ValueFormat,
  series: { date: string; value: number; note?: string }[],
  id = 'anthropic-spend-premium',
) => ({ id: 'anthropic', claims: [{ id, format, series }] })

describe('unmarkedClaimSteps', () => {
  // /theses claim 1: 1.98× to 4.28× the day DeepSeek's and Alibaba's prices joined the reading.
  it('flags a step of more than half in a day with no note', () => {
    const t = claim('ratio', [
      { date: '2026-11-03', value: 1.983 },
      { date: '2026-11-04', value: 4.275 },
    ])
    expect(unmarkedClaimSteps([t])).toEqual([
      'anthropic-spend-premium 2026-11-04: 1.983 to 4.275 in a day, no note',
    ])
  })

  it('passes the same step once the reading says what changed', () => {
    const t = claim('ratio', [
      { date: '2026-11-03', value: 1.983 },
      { date: '2026-11-04', value: 4.275, note: 'Labs counted changed: DeepSeek joined' },
    ])
    expect(unmarkedClaimSteps([t])).toEqual([])
  })

  it('passes a quarterly series, a small move and a count under ten', () => {
    const quarterly = claim('percent', [
      { date: '2026-06-30', value: 1.1 },
      { date: '2026-09-30', value: 1.7 },
    ])
    const steady = claim('ratio', [
      { date: '2026-11-03', value: 2 },
      { date: '2026-11-04', value: 2.9 },
    ])
    const small = claim('count', [
      { date: '2026-11-03', value: 2 },
      { date: '2026-11-04', value: 5 },
    ])
    expect(unmarkedClaimSteps([quarterly, steady, small])).toEqual([])
  })

  it('flags a count that falls by more than a third', () => {
    const t = claim(
      'count',
      [
        { date: '2026-12-02', value: 121 },
        { date: '2026-12-03', value: 29 },
      ],
      'compute-physical-buildout',
    )
    expect(unmarkedClaimSteps([t])).toHaveLength(1)
  })
})
