// Month-to-date arithmetic shared by the rankings and spend payloads and the panel that reads
// them. A projection is a straight line: the daily average of the days present, times the days
// in the month. Missing days are left out of the average, never counted as zero.

import { absent, type Gap } from '../../../core/shared/utils/empty-states'

/** Fewer days than this and the newest month gets no projection: one weekend day would set it. */
export const MIN_PROJECTION_DAYS = 3

/** The UTC calendar month a YYYY-MM-DD day falls in, as its first day. */
export const monthStart = (day: string) => `${day.slice(0, 7)}-01`

/** The first day of the calendar month before the one `day` falls in. */
export function previousMonth(day: string): string {
  return new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 2, 1))
    .toISOString()
    .slice(0, 10)
}

export function daysInMonthOf(day: string): number {
  return new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).getUTCDate()
}

/** The month's last day. */
export const lastDayOf = (day: string) =>
  `${day.slice(0, 7)}-${String(daysInMonthOf(day)).padStart(2, '0')}`

/** Whether a month whose newest day is `to` with `days` present can be projected. */
export function projectable(to: string, days: number): boolean {
  return to < lastDayOf(to) && days >= MIN_PROJECTION_DAYS
}

/** `value` over `days` present, stretched to the whole month. */
export const projectMonth = (value: number, days: number, daysInMonth: number) =>
  (value / days) * daysInMonth

/** Where a month's pace would be while it has under MIN_PROJECTION_DAYS on record. */
export const NO_PROJECTION_GAP: Gap = absent(
  'notReadable',
  `A projection starts once the month has ${MIN_PROJECTION_DAYS} days on record.`,
)
