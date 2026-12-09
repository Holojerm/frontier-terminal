// Sentences about press reports against filings that the lab page and the tear sheet both
// print. One function each, so the two can't count the same reports two ways.

import { count } from '../../../core/shared/utils/terminal-format'
import type {
  GroundTruthDealFiled,
  GroundTruthDealTally,
  GroundTruthWaiting,
} from '../types/ground-truth'

/**
 * One deal per filed figure: a balance filed at the same value each quarter is one. A lab's
 * aggregate obligations are one deal however each amendment of its prospectus restates them.
 */
export const filedDealKey = (
  f: Pick<GroundTruthDealFiled, 'filer' | 'label' | 'value' | 'ticker'>,
): string => (f.ticker === null ? `${f.filer}|${f.label}` : `${f.filer}|${f.label}|${f.value}`)

const plural = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`

/** Deal-size reports a later filing checked, and how many of them were within tolerance. */
export const dealWithin = (t: Pick<GroundTruthDealTally, 'scored' | 'missed'>) => ({
  within: t.scored - t.missed,
  scored: t.scored,
})

/**
 * What the deal score rests on, so a thin sample reads as thin: '49 reports of
 * 2 deals, all within 5%'. Null when nothing is scored.
 */
export function dealCoverageText(
  t: Pick<GroundTruthDealTally, 'scored' | 'missed' | 'deals'>,
  tolerancePct: number,
): string | null {
  if (!t.scored) return null
  const within = t.scored - t.missed
  const share =
    within === t.scored
      ? t.scored === 1
        ? 'within'
        : 'all within'
      : within === 0
        ? t.scored === 1
          ? 'not within'
          : 'none within'
        : `${count(within)} within`
  return `${plural(t.scored, 'report')} of ${plural(t.deals, 'deal')}, ${share} ${tolerancePct}%`
}

/** The reports that repeat a figure already filed, and the deals they repeat. Null when none do. */
export const dealRestatedText = (
  t: Pick<GroundTruthDealTally, 'restated' | 'restated_deals'>,
): string | null =>
  t.restated
    ? `${plural(t.restated, 'report')} of ${plural(t.restated_deals, 'deal')} ${t.restated === 1 ? 'repeats' : 'repeat'} a figure already filed`
    : null

/** The reports no filed figure settles, counted beside the score. */
export const dealUnsettledText = (t: Pick<GroundTruthDealTally, 'unsettled'>): string =>
  `${count(t.unsettled)} unsettled: no comparable filed figure`

/** The deal-size reports: stated, checked, within tolerance, and the rest by why. */
export function dealTallyText(t: GroundTruthDealTally, tolerancePct: number): string {
  if (t.reports === 0) return 'No press report of a deal’s size has been labeled yet.'
  const parts = [`${plural(t.reports, 'press report')} stated the size of a deal as fact.`]
  const coverage = dealCoverageText(t, tolerancePct)
  parts.push(
    coverage
      ? `A later filing settles ${coverage}.`
      : 'None could be checked against a figure filed later.',
  )
  if (t.unsettled) {
    parts.push(
      `${count(t.unsettled)} ${t.unsettled === 1 ? 'states' : 'state'} a figure no filing we read settles.`,
    )
  }
  const restated = dealRestatedText(t)
  if (restated) parts.push(`${restated}.`)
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
