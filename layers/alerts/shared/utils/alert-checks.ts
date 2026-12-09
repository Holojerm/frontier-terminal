// Checks behind this layer's number invariants (layers/alerts/server/invariants.ts): pure
// functions over the served payloads, one line per row that breaks the rule.

import type { AlertsData } from '../types/alerts'
import type { OverviewData } from '../types/overview'

type AlertPage = Pick<AlertsData, 'as_of' | 'total' | 'next_cursor'> & {
  rows: readonly Pick<AlertsData['rows'][number], 'id'>[]
}
type HomeCounts = Pick<OverviewData, 'as_of' | 'alert_count' | 'info_count'>

/**
 * Where /alerts' total isn't a count of what its list shows. The total once counted the
 * repeats the list hides, so it ran ahead of the rows. A page that reaches the oldest alert
 * holds exactly the total, no page holds more, and the home page's two counts (alerts and
 * minor changes) add up to it when both were built in the same poll tick.
 */
export function alertTotalGaps(page: AlertPage, home: HomeCounts): string[] {
  const out: string[] = []
  const ids = new Set(page.rows.map((r) => r.id))
  if (ids.size !== page.rows.length) {
    out.push(`${page.rows.length - ids.size} alerts listed twice`)
  }
  if (page.total < page.rows.length || (page.next_cursor === null && page.total !== ids.size)) {
    out.push(
      `total ${page.total}, the list holds ${page.rows.length}${page.next_cursor === null ? ' and ends there' : ''}`,
    )
  }
  const counted = home.alert_count + home.info_count
  if (page.as_of === home.as_of && counted !== page.total) {
    out.push(
      `home counts ${home.alert_count} alerts and ${home.info_count} minor (${counted}), /alerts totals ${page.total}`,
    )
  }
  return out
}
