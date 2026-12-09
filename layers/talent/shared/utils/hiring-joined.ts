// One lab's open roles as one history: the Internet Archive's weekly copies of its
// board, then the board it left (xAI's own, until its roles moved to SpaceX's), then
// the board read now. Each stretch keeps its own numbers; nothing is rescaled to meet
// the next. Where two listings don't join, the line breaks: at a board change (job ids
// did not carry over, so the step says nothing about hiring) and across every stated
// gap (ArchiveReach.gaps). A break is a column of nulls, which a chart leaves undrawn.

import type { ArchiveReach } from '../../../core/shared/types/common'
import type { HiringHistoryProvider } from '../types/hiring'
import { archivedClusterRoles, clusterLabeled } from './hiring-change'

type Board = Pick<HiringHistoryProvider, 'dates' | 'total' | 'clusters' | 'earlier_board'>

export interface LiveHiringSeries {
  dates: string[]
  total: number[]
  /** The cluster's roles per day; null where the board had no department matching it. */
  cluster: (number | null)[]
}

/**
 * A lab's own reads across a board change: the days of the board it left, then the
 * days of the board in force. A day neither board was read (between the old board's
 * last read and the new one's first) is absent. `clusterId`: the first cluster by default.
 */
export function liveHiringSeries(p: Board, clusterId?: string): LiveHiringSeries {
  const now = p.clusters.find((c) => c.id === (clusterId ?? p.clusters[0]?.id))
  const before = p.earlier_board
  const was = before?.clusters.find((c) => c.id === now?.id)
  return {
    dates: [...(before?.dates ?? []), ...p.dates],
    total: [...(before?.total ?? []), ...p.total],
    cluster: [
      ...(before?.dates ?? []).map((_, i) => was?.series[i] ?? null),
      ...p.dates.map((_, i) => (now && clusterLabeled(now) ? (now.series[i] ?? null) : null)),
    ],
  }
}

export interface HiringSince {
  /** One instant per column, oldest first: an archived copy's instant, a read day, or a break. */
  x: string[]
  total: (number | null)[]
  cluster: (number | null)[]
  /** The first day of our own reads, as it stands in `x`; null when only archived copies exist. */
  live_from: string | null
}

const time = (x: string) => Date.parse(x.length === 10 ? `${x}T00:00:00Z` : x)
const day = (x: string) => x.slice(0, 10)

/** Archived copies, then our reads, with a break wherever two neighbouring points don't join. */
export function hiringSince(
  p: Board & Pick<HiringHistoryProvider, 'archived'>,
  gaps: ArchiveReach['gaps'] = [],
): HiringSince {
  const live = liveHiringSeries(p)
  // Where the board in force starts, when it replaced another: always a break.
  const switched = p.earlier_board?.dates.length ? (p.dates[0] ?? null) : null
  const points = [
    ...p.archived
      .filter((a) => live.dates[0] === undefined || day(a.at) < live.dates[0])
      .map((a) => ({ x: a.at, total: a.total, cluster: archivedClusterRoles(a) })),
    ...live.dates.map((x, i) => ({ x, total: live.total[i]!, cluster: live.cluster[i]! })),
  ]
  const out: HiringSince = { x: [], total: [], cluster: [], live_from: live.dates[0] ?? null }
  points.forEach((point, i) => {
    const prev = points[i - 1]
    const apart =
      prev !== undefined &&
      (point.x === switched ||
        gaps.some((g) => g.from >= day(prev.x) && g.until <= day(point.x) && g.from < g.until))
    if (apart) {
      out.x.push(new Date((time(prev.x) + time(point.x)) / 2).toISOString())
      out.total.push(null)
      out.cluster.push(null)
    }
    out.x.push(point.x)
    out.total.push(point.total)
    out.cluster.push(point.cluster)
  })
  return out
}
