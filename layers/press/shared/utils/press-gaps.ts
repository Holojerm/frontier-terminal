// Why a press figure is absent, decided once per measure (DESIGN.md › Empty states and gaps).
// Each returns null exactly when the figure exists.

import { absent, type Gap } from '../../../core/shared/utils/empty-states'
import type { ReportedSeries } from '../types/reported'

/**
 * A series' 30-day median and the count of reports behind it. Revenue reports are pooled by
 * the period they cover, so reports that name none have no median.
 */
export function reportedMedianGap(s: Pick<ReportedSeries, 'recent' | 'metric'>): Gap | null {
  if (s.recent) return null
  return absent(
    'notDisclosed',
    'These reports don’t say which period the figure covers, so they are not pooled into a median.',
  )
}
