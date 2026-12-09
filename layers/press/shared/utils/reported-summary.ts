// The press summary on /revenue leads with each lab's figure as the press
// reports it now. A figure last reported years ago (OpenAI's €142B valuation
// of Oct 2024) beside this month's reads as current, so the summary keeps
// figures reported since a cut-off and folds the rest under it.

import { DAY_MS } from '../../../core/shared/utils/dates'
import type { ReportedMetric } from '../types/reported'

export const REPORTED_METRIC_LABEL: Record<ReportedMetric, string> = {
  revenue_run_rate: 'Run-rate revenue',
  revenue: 'Revenue',
  valuation: 'Valuation',
  funding: 'Round size',
  funding_total: 'Total raised',
}

/** How far back a figure's newest report may be and still lead the summary. */
export const CURRENT_REPORT_DAYS = 183

/** The series whose newest report is on or after the cut-off, and the older rest. */
export function splitReportedByAge<S extends { latest: { published_at: string } }>(
  series: readonly S[],
  asOf: string,
): { cutoff: string; current: S[]; older: S[] } {
  const cutoff = new Date(Date.parse(asOf) - CURRENT_REPORT_DAYS * DAY_MS).toISOString()
  const current: S[] = []
  const older: S[] = []
  for (const s of series) (s.latest.published_at >= cutoff ? current : older).push(s)
  return { cutoff, current, older }
}
