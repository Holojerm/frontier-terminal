import { describe, expect, it } from 'vitest'

import {
  chartLabelWidth,
  columnTimes,
  linePath,
  lonePoints,
  spreadXTicks,
  yGutter,
} from '../app/utils/line-chart'

// The line chart's geometry: where columns sit, what each series draws, and which labels fit.

const xAt = (i: number) => i * 10
const yAt = (v: number) => 100 - v

describe('columnTimes', () => {
  it('places dated columns in time', () => {
    const t = columnTimes(['2026-01-01', '2026-01-03'])
    expect(t[1]! - t[0]!).toBe(2 * 86_400_000)
  })

  it('spaces columns that are not dates evenly, never NaN', () => {
    expect(columnTimes(['2026-Q2', '2026-Q3', '2026-Q4'])).toEqual([0, 1, 2])
    expect(columnTimes(['2026-06-30', 'later'])).toEqual([0, 1])
  })
})

describe('linePath', () => {
  it('draws a line and breaks it at a null', () => {
    expect(linePath([1, 2, null, 4, 5], xAt, yAt)).toBe(
      'M0.0 99.0 L10.0 98.0 M30.0 96.0 L40.0 95.0',
    )
  })

  it('holds each value until the next in step mode', () => {
    expect(linePath([1, 2], xAt, yAt, true)).toBe('M0.0 99.0 H10.0 V98.0')
  })

  it('gives finite coordinates for a series over non-date columns', () => {
    const t = columnTimes(['2026-Q2', '2026-Q3'])
    const path = linePath([1, 2], (i) => t[i]! * 100, yAt)
    expect(path).not.toContain('NaN')
    expect(path).toBe('M0.0 99.0 L100.0 98.0')
  })
})

describe('lonePoints', () => {
  it('finds values with no neighbour on either side', () => {
    // A-rated spreads: most months fall below the five-deal floor.
    expect(lonePoints([null, 120, null, null, 118, 117, null, 130])).toEqual([1, 7])
    expect(lonePoints([5])).toEqual([0])
    expect(lonePoints([1, 2, 3])).toEqual([])
    expect(lonePoints([null, null])).toEqual([])
  })
})

describe('yGutter', () => {
  it('fits the widest tick label', () => {
    const labels = ['0 MW', '3,000 MW', '12,000 MW']
    expect(yGutter(labels)).toBeGreaterThanOrEqual(chartLabelWidth('12,000 MW') + 6)
  })

  it('keeps a floor for short labels', () => {
    expect(yGutter(['0', '5'])).toBe(40)
  })
})

describe('spreadXTicks', () => {
  const n = 24
  const times = Array.from({ length: n }, (_, i) => i)
  const labels = times.map((i) => `Sep ’${String(i).padStart(2, '0')}`)

  const ticks = (width: number) => {
    const l = 50
    const plotWidth = width - l - 20
    return spreadXTicks({
      times,
      labels,
      xAt: (i) => l + (i / (n - 1)) * plotWidth,
      width,
      plotWidth,
    })
  }

  const overlaps = (t: ReturnType<typeof ticks>) =>
    t.some((a, k) => {
      const b = t[k + 1]
      if (!b) return false
      const w = (x: typeof a) => chartLabelWidth(x.label)
      const right = a.anchor === 'start' ? a.x + w(a) : a.anchor === 'end' ? a.x : a.x + w(a) / 2
      const left = b.anchor === 'start' ? b.x : b.anchor === 'end' ? b.x - w(b) : b.x - w(b) / 2
      return left < right
    })

  it('draws five labels on a wide chart', () => {
    expect(ticks(800)).toHaveLength(5)
  })

  it('thins labels on a phone so none overlap, keeping the newest', () => {
    const narrow = ticks(340)
    expect(narrow.length).toBeLessThan(5)
    expect(narrow.length).toBeGreaterThanOrEqual(2)
    expect(overlaps(narrow)).toBe(false)
    expect(narrow.at(-1)!.i).toBe(n - 1)
  })

  it('anchors end labels to their own edge', () => {
    const t = ticks(800)
    expect(t[0]!.anchor).toBe('middle')
    const edge = spreadXTicks({
      times: [0, 1],
      labels: ['Jan', 'Dec 2026'],
      xAt: (i) => i * 100,
      width: 100,
      plotWidth: 100,
    })
    expect(edge.map((k) => k.anchor)).toEqual(['start', 'end'])
  })

  it('returns nothing for no columns', () => {
    expect(spreadXTicks({ times: [], labels: [], xAt, width: 300, plotWidth: 200 })).toEqual([])
  })
})
