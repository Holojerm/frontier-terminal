// The chart side of the weekly adoption series (AdoptionData's `weekly`).
// The API lists only the weeks that have rows, so a chart lays out every
// Monday between the first and the last: a week with no rows then breaks the
// line instead of being bridged.

import { DAY_MS } from '../../../core/shared/utils/dates'
import { absent, type Gap, type Measured } from '../../../core/shared/utils/empty-states'

/** Every Monday from `first` to `last` (both Mondays, YYYY-MM-DD), ascending. */
export function weekColumns(first: string, last: string): string[] {
  const out: string[] = []
  const end = Date.parse(`${last}T00:00:00Z`)
  for (let t = Date.parse(`${first}T00:00:00Z`); t <= end; t += 7 * DAY_MS)
    out.push(new Date(t).toISOString().slice(0, 10))
  return out
}

/**
 * Each column's total, or null where the week is missing, partial, or fails
 * `keep`. A partial week's total covers fewer days, so drawn it would read as
 * a drop.
 */
export function weekValues<W extends AdoptionWeek>(
  weekly: readonly W[],
  columns: readonly string[],
  keep: (w: W) => boolean = () => true,
): (number | null)[] {
  const at = new Map(weekly.map((w) => [w.week, w]))
  return columns.map((c) => {
    const w = at.get(c)
    return w && !w.partial && keep(w) ? w.total : null
  })
}

/** The newest week with all seven days on record. */
export function newestFullWeek<W extends AdoptionWeek>(weekly: readonly W[]): W | null {
  for (let i = weekly.length - 1; i >= 0; i--) if (!weekly[i]!.partial) return weekly[i]!
  return null
}

/**
 * The week a weekly share leads with: the newest with all seven days, else
 * the newest there is. A share over a week's first day is that day's mix.
 */
export function headlineWeek<W extends { days: number }>(weekly: readonly W[]): W | null {
  return weekly.findLast((w) => w.days === 7) ?? weekly.at(-1) ?? null
}

/** Where a series' newest-week figure would be before it has a week to show. */
export const NO_FULL_WEEK_GAP: Gap = absent('notReadable', 'No full week on record yet.')

/**
 * One series' cell in a table of every week. A week before the series' first is not a gap:
 * the package or agent has no history there, so the cell is left out (null). A later week
 * with no row is one we hold no count for, or `after` past the series' last week (a count
 * that stopped says so).
 */
export function weekCell<W extends { week: string }>(
  weeks: readonly W[],
  week: string,
  text: (w: W) => string,
  after: Gap | null = null,
): Measured | null {
  const w = weeks.find((x) => x.week === week)
  if (w) return { value: text(w), gap: null }
  const first = weeks[0]
  if (!first || week < first.week) return null
  return {
    value: null,
    gap:
      (week > weeks.at(-1)!.week ? after : null) ??
      absent('notReadable', 'We hold no count for this week.'),
  }
}
