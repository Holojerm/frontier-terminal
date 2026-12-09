// Checks behind this layer's number invariants (layers/theses/server/invariants.ts): pure
// functions over the served payload, one line per row that breaks the rule.

import type { ThesisView } from './thesis-types'

type ClaimSeries = Pick<ThesisView, 'id'> & {
  claims: readonly Pick<ThesisView['claims'][number], 'id' | 'format' | 'series'>[]
}

/** A reading this many times the one before, or that fraction of it, is a step. */
export const CLAIM_STEP = 1.5
// A count under ten doubles on one posting or one filing.
const SMALL_COUNT = 10
const DAY_MS = 86_400_000

/**
 * Day-over-day steps in a measured claim's series that carry no note of what changed. Demand
 * and prices don't move by half overnight; what a reading counts does (claim 1 rose 2.2× the
 * day two more labs' prices joined its denominator), and the series says so in `note`.
 * Monthly and quarterly series are left alone: a quarter can move that far.
 */
export function unmarkedClaimSteps(theses: readonly ClaimSeries[]): string[] {
  const out: string[] = []
  for (const t of theses) {
    for (const c of t.claims) {
      for (let i = 1; i < c.series.length; i++) {
        const before = c.series[i - 1]!
        const point = c.series[i]!
        const days = (Date.parse(point.date) - Date.parse(before.date)) / DAY_MS
        const low = Math.min(before.value, point.value)
        const high = Math.max(before.value, point.value)
        if (days > 1 || low <= 0 || high / low <= CLAIM_STEP) continue
        if (c.format === 'count' && low < SMALL_COUNT) continue
        if (point.note) continue
        out.push(`${c.id} ${point.date}: ${before.value} to ${point.value} in a day, no note`)
      }
    }
  }
  return out
}
