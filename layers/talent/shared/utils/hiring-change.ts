// The change in a lab's open roles over the comparison window, said the same way on
// every surface. A series younger than the window (xAI's restarted on SpaceX's board)
// has no window change: it says the change since the series began instead.

import { EMPTY, absent, type Gap, type Measured } from '../../../core/shared/utils/empty-states'
import { count, dayLabel, signed } from '../../../core/shared/utils/terminal-format'
import type { ClusterSeries, HiringCompare } from '../types/hiring'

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
 * Where a cluster's count would be when no department on the board matches it (OpenAI's
 * and Mistral's boards have no physical-infrastructure label): the board doesn't state it.
 * A zero there would count labels, not roles.
 */
export const CLUSTER_UNLABELED_GAP = {
  title: EMPTY.notDisclosed,
  reason: 'No department on this board matches the departments we count as infrastructure.',
} as const

/** A cluster's count, or the unlabeled gap's title (Not disclosed) when no department matches it. */
export function clusterCount(c: { now: number; departments: readonly unknown[] }): string {
  return clusterLabeled(c) ? count(c.now) : CLUSTER_UNLABELED_GAP.title
}

/** Some department on the board matches the cluster, so its count is a count of roles. */
export const clusterLabeled = (c: { departments: readonly unknown[] }) => c.departments.length > 0

/**
 * An archived copy's first-cluster roles, or null where the copy has no
 * cluster or no department matching it: drawn as 0, OpenAI's board read as
 * three years without an infrastructure role.
 */
export function archivedClusterRoles(a: {
  clusters: readonly { open_roles: number; departments: readonly unknown[] }[] | null
}): number | null {
  const c = a.clusters?.[0]
  return c && clusterLabeled(c) ? c.open_roles : null
}

/** Why a board has no change yet: its series has one day, and a change needs two. */
export const hiringChangeGap = (display: string): Gap =>
  absent(
    'notReadable',
    'We’ve read this board on one day so far, so there is no earlier count to compare.',
    `Why ${display} has no change`,
  )

/**
 * A board's infrastructure count and its change over the window, each a figure or the gap
 * that applies: no department matches (CLUSTER_UNLABELED_GAP), or one day of history.
 */
export function clusterCells(
  display: string,
  cluster: Pick<ClusterSeries, 'now' | 'then' | 'departments'> | null,
  change: Pick<HiringChange, 'days' | 'since'> | null,
): { count: Measured; delta: Measured } {
  const unlabeled: Gap | null = !cluster
    ? absent('notCovered', 'We count no infrastructure departments for this board.')
    : clusterLabeled(cluster)
      ? null
      : { ...CLUSTER_UNLABELED_GAP, name: `Why ${display} has no infrastructure count` }
  if (unlabeled || !cluster)
    return { count: { value: null, gap: unlabeled! }, delta: { value: null, gap: unlabeled! } }
  return {
    count: { value: count(cluster.now), gap: null },
    delta:
      cluster.then === null || !change
        ? { value: null, gap: hiringChangeGap(display) }
        : {
            value: hiringChangeLabel({ ...change, delta: cluster.now - cluster.then }, 'cell'),
            gap: null,
          },
  }
}
