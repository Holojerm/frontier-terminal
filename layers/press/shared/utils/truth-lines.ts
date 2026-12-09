// Sentences about press reports against filings that the lab page and the tear sheet both
// print. One function each, so the two can't count the same reports two ways.

import { count } from '../../../core/shared/utils/terminal-format'
import type { GroundTruthDealTally, GroundTruthWaiting } from '../types/ground-truth'

const plural = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`

/** Deal-size reports a later filing checked, and how many of them were within tolerance. */
export const dealWithin = (t: Pick<GroundTruthDealTally, 'scored' | 'missed'>) => ({
  within: t.scored - t.missed,
  scored: t.scored,
})

/** The deal-size reports: stated, checked, within tolerance, and the rest by why. */
export function dealTallyText(t: GroundTruthDealTally, tolerancePct: number): string {
  if (t.reports === 0) return 'No press report of a deal’s size has been labeled yet.'
  const parts = [`${plural(t.reports, 'press report')} stated the size of a deal as fact.`]
  const { within } = dealWithin(t)
  parts.push(
    t.scored
      ? `${count(t.scored)} could be checked against a figure filed later, and ${count(within)} ${within === 1 ? 'was' : 'were'} within ${tolerancePct}%.`
      : 'None could be checked against a figure filed later.',
  )
  if (t.unsettled) {
    parts.push(
      `${count(t.unsettled)} ${t.unsettled === 1 ? 'states' : 'state'} a figure no filing we read settles.`,
    )
  }
  if (t.restated) {
    parts.push(
      `${count(t.restated)} ${t.restated === 1 ? 'repeats' : 'repeat'} a figure already filed.`,
    )
  }
  if (t.open) parts.push(`${count(t.open)} ${t.open === 1 ? 'waits' : 'wait'} for a filing.`)
  return parts.join(' ')
}

/** Reports of revenue, valuation or funding that no filing can check yet. */
export const waitingReports = (waiting: readonly Pick<GroundTruthWaiting, 'reports'>[]): number =>
  waiting.reduce((n, w) => n + w.reports, 0)

export function waitingText(reports: number): string {
  if (reports === 0) return 'No reported figure is waiting.'
  return `${plural(reports, 'report')} of revenue, valuation or funding ${reports === 1 ? 'waits' : 'wait'} for a filing that can check ${reports === 1 ? 'it' : 'them'}.`
}
