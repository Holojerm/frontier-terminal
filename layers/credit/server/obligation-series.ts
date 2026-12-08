// One series per company and kind of off-balance-sheet obligation, from the rows the
// obligations reader stored: each date's figures as the first filing to state that date
// gave them (a later 10-Q repeating the year-end figure as a comparative doesn't replace
// it). A filing whose period covers the date beats one that named it as a date after its
// own period: Meta's 10-Q for June 2026 gave a figure as of September 30, which its
// September 10-Q then stated for the quarter itself. A date's value is the largest figure
// stated for it, never a sum: filers tag a total beside its parts (NVIDIA's $108.5 billion
// beside the $105 billion SB Energy guarantee), and the same number twice (Microsoft's
// operating and finance leases on one figure, kept once).

import type * as tables from '#server/db/schema'

export type ObligationRow = typeof tables.offBalanceObligations.$inferSelect

export interface SeriesPoint {
  as_of: string
  value: number
  after_period: boolean
  rows: ObligationRow[]
}

const BACKSTOP = /\bbackstop/i

/**
 * The kind a stored row belongs to. Rows read before the parser let the word "backstop"
 * win were filed as guarantees when the filer tagged the figure with the generic guarantee
 * concept (Broadcom's "maximum potential liability under the Backstop").
 */
export function obligationKind(r: Pick<ObligationRow, 'kind' | 'quote'>): ObligationKind {
  const kind = r.kind as ObligationKind
  return kind === 'guarantee' && BACKSTOP.test(r.quote) ? 'credit-backstop' : kind
}

const firstFiled = (a: ObligationRow, b: ObligationRow) =>
  Number(a.as_of > a.period_end) - Number(b.as_of > b.period_end) ||
  a.filed.localeCompare(b.filed) ||
  a.accession_no.localeCompare(b.accession_no)

/** One row per figure and words: the same number tagged on two members is one figure. */
function distinct(rows: readonly ObligationRow[]): ObligationRow[] {
  const seen = new Set<string>()
  return rows.filter((r) => {
    const key = `${r.value}|${r.quote}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** ticker|kind → points, oldest first. */
export function obligationSeries(rows: readonly ObligationRow[]): Map<string, SeriesPoint[]> {
  const byDate = new Map<string, ObligationRow[]>()
  for (const stored of rows) {
    const kind = obligationKind(stored)
    const r = kind === stored.kind ? stored : { ...stored, kind }
    const key = `${r.ticker}|${r.kind}|${r.as_of}`
    byDate.set(key, [...(byDate.get(key) ?? []), r])
  }
  const out = new Map<string, SeriesPoint[]>()
  for (const [key, all] of byDate) {
    const first = [...all].sort(firstFiled)[0]!
    const same = distinct(
      all
        .filter((r) => r.accession_no === first.accession_no)
        .sort((a, b) => b.value - a.value || a.id.localeCompare(b.id)),
    )
    const series = key.slice(0, key.lastIndexOf('|'))
    out.set(series, [
      ...(out.get(series) ?? []),
      {
        as_of: first.as_of,
        value: Math.max(...same.map((r) => r.value)),
        after_period: first.as_of > first.period_end,
        rows: same,
      },
    ])
  }
  for (const points of out.values()) points.sort((a, b) => a.as_of.localeCompare(b.as_of))
  return out
}

/** The newest point inside its filing's period, or the newest of all when none is. */
export const latestPoint = (points: readonly SeriesPoint[]): SeriesPoint | null =>
  points.findLast((p) => !p.after_period) ?? points.at(-1) ?? null
