// Whether a status-page incident is still open. The vendor's own status wins:
// some feeds (DeepSeek's) say "Resolved" without a resolution time we can
// parse, and a missing time must not read as an open incident.

/** Final states in the vendors' own words (Statuspage, incident.io, Google, xAI), lower-cased. */
const CLOSED_STATUSES = new Set(['resolved', 'completed', 'postmortem', 'closed', 'available'])

export function isIncidentOpen(i: { resolved_at: string | null; status?: string | null }): boolean {
  if (i.resolved_at !== null) return false
  const status = i.status?.trim().toLowerCase()
  return !status || !CLOSED_STATUSES.has(status)
}

/**
 * One scale for the vendors' impact words, so the column compares down the page: Statuspage's
 * none/minor/major/critical, xAI's info/disruption/outage, Google's low/medium/high. The
 * vendor's own word stays beside it. Null where the feed publishes none, or a word we don't
 * know, which prints as given.
 */
export type ImpactLevel = 'minor' | 'major' | 'outage'

const IMPACT_LEVEL: Record<string, ImpactLevel> = {
  none: 'minor',
  info: 'minor',
  maintenance: 'minor',
  minor: 'minor',
  low: 'minor',
  major: 'major',
  disruption: 'major',
  medium: 'major',
  critical: 'outage',
  outage: 'outage',
  high: 'outage',
}

export function impactLevel(impact: string | null): ImpactLevel | null {
  return impact === null ? null : (IMPACT_LEVEL[impact.trim().toLowerCase()] ?? null)
}

/**
 * Minutes inside [fromMs, toMs] with at least one incident open: overlapping incidents count
 * once. An open incident runs to `toMs`. One whose feed gives no resolution time but calls it
 * resolved adds nothing, since its length is unknown.
 */
export function minutesWithIncidentOpen(
  incidents: readonly { started_at: string; resolved_at: string | null; status?: string | null }[],
  fromMs: number,
  toMs: number,
): number {
  const spans = incidents
    .flatMap((i) => {
      const start = Date.parse(i.started_at)
      const end =
        i.resolved_at !== null ? Date.parse(i.resolved_at) : isIncidentOpen(i) ? toMs : NaN
      if (!Number.isFinite(start) || !Number.isFinite(end)) return []
      const s = Math.max(start, fromMs)
      const e = Math.min(end, toMs)
      return e > s ? [[s, e] as const] : []
    })
    .sort((a, b) => a[0] - b[0])
  let total = 0
  let runStart = -Infinity
  let runEnd = -Infinity
  for (const [s, e] of spans) {
    if (s > runEnd) {
      if (runEnd > runStart) total += runEnd - runStart
      runStart = s
      runEnd = e
    } else runEnd = Math.max(runEnd, e)
  }
  if (runEnd > runStart) total += runEnd - runStart
  return Math.round(total / 60_000)
}

/** The median length in minutes of the incidents that state both ends; null with none. */
export function medianIncidentMinutes(
  incidents: readonly { started_at: string; resolved_at: string | null }[],
): number | null {
  const lengths = incidents
    .flatMap((i) => {
      if (i.resolved_at === null) return []
      const m = (Date.parse(i.resolved_at) - Date.parse(i.started_at)) / 60_000
      return Number.isFinite(m) && m >= 0 ? [m] : []
    })
    .sort((a, b) => a - b)
  if (!lengths.length) return null
  const mid = Math.floor(lengths.length / 2)
  return Math.round(lengths.length % 2 ? lengths[mid]! : (lengths[mid - 1]! + lengths[mid]!) / 2)
}
