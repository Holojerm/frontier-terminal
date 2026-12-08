// The change in a lab's open roles over the comparison window, said the same way on
// every surface. A series younger than the window (xAI's restarted on SpaceX's board)
// has no window change: it says the change since the series began instead.

import { count, dayLabel, signed } from '../../../core/shared/utils/terminal-format'
import type { HiringCompare } from '../types/hiring'

export interface HiringChange {
  delta: number
  days: number
  /** The comparison date (YYYY-MM-DD) when the series is younger than the window; else null. */
  since: string | null
}

export function hiringChange(
  compare: HiringCompare | null,
  windowDays: number,
): HiringChange | null {
  if (!compare) return null
  // A daily series reaches back exactly windowDays when it covers the window; a day of
  // slack keeps one missed poll at the start from relabeling a full window.
  const full = compare.days >= windowDays - 1
  return {
    delta: compare.total_now - compare.total_then,
    days: compare.days,
    since: full ? null : compare.at.slice(0, 10),
  }
}

/**
 * `cell` sits under a "Δ 30d" header ("−6"), `short` in a readout ("−6 in 30d"),
 * `long` in prose ("−6 in 30 days"). A partial window reads "−5 since Dec 3" in all three.
 */
export function hiringChangeLabel(
  c: Pick<HiringChange, 'delta' | 'days' | 'since'>,
  form: 'cell' | 'short' | 'long',
): string {
  if (c.since !== null) return `${signed(c.delta)} since ${dayLabel(c.since)}`
  if (form === 'cell') return signed(c.delta)
  return form === 'short'
    ? `${signed(c.delta)} in ${c.days}d`
    : `${signed(c.delta)} in ${c.days} days`
}

/**
 * A cluster's count, or "not labeled" when no department on the board matches it
 * (OpenAI's and Mistral's boards have no physical-infrastructure label). A zero there
 * counts labels, not roles.
 */
export function clusterCount(c: { now: number; departments: readonly unknown[] }): string {
  return c.departments.length === 0 ? 'not labeled' : count(c.now)
}
