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

/**
 * Every deal report in exactly one place: scored, unsettled (no comparable filed figure),
 * restated (repeats a figure already filed) or open (waits for a filing). Each page that
 * counts deal reports reads these parts, so the counts add up to the same total everywhere.
 */
export function dealSplit(
  t: Pick<GroundTruthDealTally, 'reports' | 'scored' | 'unsettled' | 'restated' | 'open'> &
    Partial<Pick<GroundTruthDealTally, 'restated_deals'>>,
) {
  return {
    reports: t.reports,
    scored: t.scored,
    unscored: t.unsettled + t.restated + t.open,
    unsettled: t.unsettled,
    restated: t.restated,
    /** The filed figures the restated reports repeat, one per deal. */
    restated_deals: t.restated_deals ?? null,
    open: t.open,
  }
}

/** The unscored parts, largest kinds named the same way on every page. */
function unscoredParts(t: ReturnType<typeof dealSplit>): string[] {
  return [
    t.unsettled ? `${count(t.unsettled)} unsettled` : '',
    t.restated
      ? `${count(t.restated)} ${t.restated === 1 ? 'repeats' : 'repeat'} a filed figure${t.restated_deals ? ` (${plural(t.restated_deals, 'deal')})` : ''}`
      : '',
    t.open ? `${count(t.open)} ${t.open === 1 ? 'waits' : 'wait'} for a filing` : '',
  ].filter(Boolean)
}

/** The reports no filing scores, by why: '909 not scored: 898 unsettled, 11 repeat a filed figure'. */
export function dealUnscoredText(
  tally: Pick<GroundTruthDealTally, 'reports' | 'scored' | 'unsettled' | 'restated' | 'open'> &
    Partial<Pick<GroundTruthDealTally, 'restated_deals'>>,
): string {
  const t = dealSplit(tally)
  const parts = unscoredParts(t)
  if (parts.length === 1 && t.unsettled)
    return `${count(t.unsettled)} unsettled: no comparable filed figure`
  return `${count(t.unscored)} not scored: ${parts.join(', ')}`
}

/** Every deal report and where it went: '933 deal reports: 24 scored, 898 unsettled, …'. */
export function dealReportsText(
  tally: Pick<GroundTruthDealTally, 'reports' | 'scored' | 'unsettled' | 'restated' | 'open'> &
    Partial<Pick<GroundTruthDealTally, 'restated_deals'>>,
): string {
  const t = dealSplit(tally)
  if (!t.unscored) return `${plural(t.reports, 'deal report')}, all scored`
  const parts = [`${count(t.scored)} scored`, ...unscoredParts(t)]
  return `${plural(t.reports, 'deal report')}: ${parts.join(', ')}`
}

/** The toggle over the unscored reports, counting the same reports dealUnscoredText does. */
export const dealUnscoredToggle = (
  tally: Pick<GroundTruthDealTally, 'reports' | 'scored' | 'unsettled' | 'restated' | 'open'> &
    Partial<Pick<GroundTruthDealTally, 'restated_deals'>>,
): string => {
  const n = dealSplit(tally).unscored
  return `Show the ${count(n)} deal ${n === 1 ? 'report' : 'reports'} not scored`
}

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
  if (dealSplit(t).unscored) parts.push(`${dealUnscoredText(t)}.`)
  return parts.join(' ')
}

/** Reports of revenue, valuation or funding that no filing can check yet. */
export const waitingReports = (waiting: readonly Pick<GroundTruthWaiting, 'reports'>[]): number =>
  waiting.reduce((n, w) => n + w.reports, 0)

export function waitingText(reports: number): string {
  if (reports === 0) return 'No reported figure is waiting.'
  return `${plural(reports, 'report')} of revenue, valuation or funding ${reports === 1 ? 'waits' : 'wait'} for a filing that can check ${reports === 1 ? 'it' : 'them'}.`
}
