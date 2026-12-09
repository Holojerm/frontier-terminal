// The series read from the Internet Archive's copies (wave 2 of
// docs/alpha-waves.md), as pure functions of what the hiring, incident and GPU
// queries already return. A copy says what the page showed the day the Archive
// took it, which was public that day, so no point here reads ahead.

import type { Point } from './harness'

/** The first day of the month before the one `date` falls in. */
export function monthBefore(date: string): string {
  const [y, m] = date.split('-').map(Number) as [number, number]
  return m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, '0')}-01`
}

/**
 * Open roles on the archived copies of a board, then on our own reads of it.
 * The archived board and the live one can be different boards (DeepMind's own
 * against Google's careers site), so no change is read across the join: the
 * archived copies stop a whole month before the month of our first read.
 */
export function hiringWithArchive(
  archived: readonly { at: string; total: number }[],
  live: readonly Point[],
): Point[] {
  const firstLive = live[0]?.date
  const until = firstLive ? monthBefore(firstLive) : null
  const older = archived
    .map((p) => ({ date: p.at.slice(0, 10), value: p.total }))
    .filter((p) => p.value > 0 && (until === null || p.date < until))
    .sort((a, b) => (a.date < b.date ? -1 : 1))
  return [...older, ...live]
}

/** A month counts when the archived copies reach all of it, to rounding. */
const FULL_MONTH = 0.999

/**
 * A lab's incidents per month before the month we began reading its status feed
 * ourselves, for the months reached in full. A month partly out of reach would
 * read as a quiet one. /api/incidents runs the same series on through our own
 * reads; the signal stops where it was registered to.
 */
export function incidentMonths(
  months: readonly string[],
  lab:
    | {
        counts: readonly (number | null)[]
        covered: readonly number[]
        live_from: string | null
      }
    | undefined,
): Point[] {
  const until = lab?.live_from?.slice(0, 7)
  const points: Point[] = []
  months.forEach((month, i) => {
    if (!until || month >= until) return
    const count = lab?.counts[i] ?? null
    if (count !== null && (lab?.covered[i] ?? 0) >= FULL_MONTH) {
      points.push({ date: `${month}-01`, value: count })
    }
  })
  return points
}

/** One provider's price for a GPU on each archived copy that priced it. */
export function archivedGpuPoints(
  points: readonly { at: string; h100: number | null; b200: number | null }[],
  gpu: 'H100' | 'B200',
): Point[] {
  const out: Point[] = []
  for (const p of points) {
    const value = gpu === 'H100' ? p.h100 : p.b200
    if (value !== null && value > 0) out.push({ date: p.at.slice(0, 10), value })
  }
  return out
}
