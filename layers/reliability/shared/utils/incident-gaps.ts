// Why an incident figure is absent on /incidents. A length needs a start and an end from
// the lab's own feed: an incident still open has no length yet, which is not a gap, and a
// window with no incident has no median to take.

import { absent, type Gap, type Measured } from '../../../core/shared/utils/empty-states'

/**
 * Minutes from an incident's start to its resolution. Null while it is open: there is no
 * length yet, and its status says so. A gap when the feed's two times give no length.
 */
export function incidentDuration(i: {
  started_at: string
  resolved_at: string | null
}): Measured<number> | null {
  if (i.resolved_at === null) return null
  const minutes = Math.round((Date.parse(i.resolved_at) - Date.parse(i.started_at)) / 60_000)
  return Number.isFinite(minutes) && minutes >= 0
    ? { value: minutes, gap: null }
    : {
        value: null,
        gap: absent(
          'notReadable',
          'The feed’s start and end times for this incident give no length.',
        ),
      }
}

/**
 * Why a lab's newest window has no median incident length, or null when it has one or had
 * no incident to measure (the count beside it is 0, and that is the reading).
 */
export function medianLengthGap(p: {
  display: string
  last_window: number
  median_minutes_last_window: number | null
}): Gap | null {
  if (p.median_minutes_last_window !== null || p.last_window === 0) return null
  return absent(
    'notDisclosed',
    'None of the window’s incidents states both a start and an end on the feed.',
    `Why ${p.display} has no median length`,
  )
}
