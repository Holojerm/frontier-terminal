// Checks behind this layer's number invariants (layers/press/server/invariants.ts): pure
// functions over the served payloads, one line per row that breaks the rule.

import type { GroundTruthData, GroundTruthDeals } from '../types/ground-truth'
import type { ReportedSeries } from '../types/reported'
import { dealSplit } from './truth-lines'

type DealCounts = Pick<GroundTruthDeals, 'reports' | 'tally'>

/**
 * Where the deal-report counts stop adding up. Every page that counts them reads dealSplit,
 * so its parts must sum to the reports, and the listed rows (every scored report, then the
 * newest unscored) must match the tally they sit under: /ground-truth, the lab panel and
 * compare once read 898, 909 and 933 for one lab.
 */
export function dealCountGaps(d: DealCounts): string[] {
  const t = dealSplit(d.tally)
  const out: string[] = []
  if (t.scored + t.unscored !== t.reports) {
    out.push(
      `${t.reports} deal reports, but ${t.scored} scored + ${t.unsettled} unsettled + ${t.restated} restated + ${t.near} near + ${t.open} open = ${t.scored + t.unscored}`,
    )
  }
  const listed = (...states: GroundTruthDeals['reports'][number]['state'][]) =>
    d.reports.filter((r) => states.includes(r.state)).length
  const scored = listed('matched', 'missed')
  if (scored !== d.tally.scored) {
    out.push(`tally says ${d.tally.scored} scored, the list holds ${scored}`)
  }
  if (listed('missed') !== d.tally.missed) {
    out.push(`tally says ${d.tally.missed} missed, the list holds ${listed('missed')}`)
  }
  for (const state of ['restated', 'near', 'open', 'unsettled'] as const) {
    if (listed(state) > d.tally[state]) {
      out.push(`tally says ${d.tally[state]} ${state}, the list holds ${listed(state)}`)
    }
  }
  if (d.tally.deals > d.tally.scored || d.tally.restated_deals > d.tally.restated) {
    out.push(
      `more deals than reports: ${d.tally.deals} of ${d.tally.scored} scored, ${d.tally.restated_deals} of ${d.tally.restated} restated`,
    )
  }
  return out
}

type RevenueScore = Pick<GroundTruthData, 'resolutions' | 'near' | 'tally'>

/**
 * Where the revenue score counts a report that could not have missed. Only a report that
 * names its period is scored: one matched by its amount alone is near, listed apart and
 * left out of the hit rate and the median error that /ground-truth, the lab page, the tear
 * sheet and compare all print from the tally.
 */
export function revenueScoreGaps(d: RevenueScore): string[] {
  const out: string[] = []
  const scored = d.resolutions.flatMap((r) => r.reports)
  for (const r of scored) {
    if (r.matched_by !== 'stated' || (r.state !== 'matched' && r.state !== 'missed')) {
      out.push(`${r.url} is scored as ${r.state} by ${r.matched_by ?? 'nothing'}`)
    }
  }
  if (scored.length !== d.tally.reports) {
    out.push(`tally says ${d.tally.reports} scored, the resolutions hold ${scored.length}`)
  }
  const missed = scored.filter((r) => r.state === 'missed').length
  if (missed !== d.tally.missed) {
    out.push(`tally says ${d.tally.missed} missed, the resolutions hold ${missed}`)
  }
  for (const r of d.near) {
    if (r.state !== 'near') out.push(`${r.url} is listed as near but is ${r.state}`)
  }
  if (d.near.length !== d.tally.near) {
    out.push(`tally says ${d.tally.near} near, the list holds ${d.near.length}`)
  }
  return out
}

type ReportedSpread = Pick<ReportedSeries, 'lab' | 'metric' | 'currency' | 'recent' | 'quarters'>

/**
 * Reported ranges that don't hold their median, or run further from it than `band` times
 * (terminal-reported.ts › RANGE_BAND): one misread headline once printed Anthropic's
 * valuation as $14.0B to $3.00T.
 */
export function wideReportedRanges(series: readonly ReportedSpread[], band: number): string[] {
  const out: string[] = []
  for (const s of series) {
    const spreads = [
      ...s.quarters.map((q) => ({ when: q.quarter, ...q })),
      ...(s.recent ? [{ when: 'recent', ...s.recent }] : []),
    ]
    for (const q of spreads) {
      const holds = q.low <= q.median && q.median <= q.high
      const near = q.low * band >= q.median && q.high <= q.median * band
      if (holds && near && q.outside < q.reports) continue
      out.push(
        `${s.lab} ${s.metric} ${s.currency} ${q.when}: ${q.low} to ${q.high} around a median of ${q.median}, ${q.outside} of ${q.reports} left out`,
      )
    }
  }
  return out
}
