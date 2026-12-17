import { describe, expect, it } from 'vitest'

import type { SignalCell, SignalStat } from '../shared/utils/signals'
import { heldOutPValues, pValueBins } from '../shared/utils/signal-pvalues'

const stat = (p_value: number | null, status: SignalStat['status'] = 'ok'): SignalStat => ({
  status,
  n: 40,
  estimate: 0.1,
  t_stat: 1,
  p_value,
})
const cell = (out: SignalStat, inSample = stat(0.5)): SignalCell => ({
  ticker: 'NVDA',
  horizon: 5,
  in: inSample,
  out,
})

describe('heldOutPValues', () => {
  it('is every held-out result, and no thin cell or in-sample p', () => {
    const series = [
      { cells: [cell(stat(0.03)), cell(stat(null, 'thin'), stat(0.01))] },
      { cells: [cell(stat(0.62)), cell(stat(null))] },
    ]
    expect(heldOutPValues(series)).toEqual([0.03, 0.62])
  })
})

describe('pValueBins', () => {
  it('counts 20 equal ranges, each closed at its lower edge, with p = 1 in the last', () => {
    const bins = pValueBins([0, 0.049, 0.05, 0.51, 0.999, 1])
    expect(bins.counts).toHaveLength(20)
    expect(bins.counts[0]).toBe(2)
    expect(bins.counts[1]).toBe(1)
    expect(bins.counts[10]).toBe(1)
    expect(bins.counts[19]).toBe(2)
    expect(bins.n).toBe(6)
    expect(bins.under).toBe(2)
  })

  it('expects the same count in every range when nothing leads', () => {
    const bins = pValueBins(Array.from({ length: 665 }, (_, i) => i / 665))
    expect(bins.expected).toBeCloseTo(33.25)
    expect(bins.ranges[0]).toEqual({ from: 0, to: 0.05, count: bins.counts[0] })
    expect(bins.ranges.at(-1)).toMatchObject({ from: 0.95, to: 1 })
  })
})
