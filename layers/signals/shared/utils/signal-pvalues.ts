// The held-out p-values of every tested cell, counted in equal ranges, for the histogram on
// /signals. If no series led anything, a p-value is as likely to fall in one range as in
// any other, so the bars would be level. A real effect piles tests into the first range.

import type { SignalCell } from './signals'

export const P_VALUE_BINS = 20

/** Below this many held-out results a bar holds too few tests to read. */
export const P_VALUE_MIN_TESTS = 100

export interface PValueBins {
  /** Tests counted. */
  n: number
  counts: number[]
  ranges: { from: number; to: number; count: number }[]
  /** Tests a range would hold if they spread evenly. */
  expected: number
  /** Tests in the first range, p under 1 / bins. */
  under: number
}

/** The held-out p-value of every cell that has one. A thin cell has none. */
export function heldOutPValues(series: readonly { cells: readonly SignalCell[] }[]): number[] {
  return series.flatMap((s) =>
    s.cells.flatMap((c) => (c.out.p_value === null ? [] : [c.out.p_value])),
  )
}

/** `ps` counted in `bins` equal ranges of [0, 1], each closed at its lower edge. */
export function pValueBins(ps: readonly number[], bins = P_VALUE_BINS): PValueBins {
  const counts = Array.from({ length: bins }, () => 0)
  for (const p of ps) counts[Math.min(bins - 1, Math.max(0, Math.floor(p * bins)))]! += 1
  return {
    n: ps.length,
    counts,
    ranges: counts.map((count, i) => ({ from: i / bins, to: (i + 1) / bins, count })),
    expected: ps.length / bins,
    under: counts[0]!,
  }
}
