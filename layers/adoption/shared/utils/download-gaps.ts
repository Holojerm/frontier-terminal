// Why a package's 28-day figures are absent on the downloads table. A change needs the 28
// days before; the adjusted change exists for npm only (its control basket is npm's); the
// share is taken over the core SDKs, so a coding agent's package has none.

import { absent, type Gap } from '../../../core/shared/utils/empty-states'
import { pctChange } from '../../../core/shared/utils/terminal-format'

interface DownloadWindows {
  package: string
  last_28d: number | null
  prior_28d: number | null
  normalized_last_28d: number | null
  normalized_prior_28d: number | null
  share_28d: number | null
  series: { normalized: string | null; share: string | null }
}

const NO_PRIOR = 'No downloads on record for the 28 days before, so there is nothing to compare.'

/**
 * Why a package has no 28-day figures at all, for every table that lists it: its row states
 * this once in place of them. Null when it has a full newest 28 days.
 */
export function downloadWindowGap(d: Pick<DownloadWindows, 'package' | 'last_28d'>): Gap | null {
  if (d.last_28d !== null) return null
  return absent('notReadable', 'No full 28 days on record yet.', `Why ${d.package} has no figures`)
}

/** Why a package has no change against the prior 28 days. Null when it has one. */
export function downloadChangeGap(d: DownloadWindows): Gap | null {
  if (pctChange(d.prior_28d, d.last_28d) !== null) return null
  return absent('notReadable', NO_PRIOR, `Why ${d.package} has no change`)
}

/** Why a package has no change against npm's control basket. Null when it has one. */
export function downloadAdjustedGap(d: DownloadWindows): Gap | null {
  if (pctChange(d.normalized_prior_28d, d.normalized_last_28d) !== null) return null
  const name = `Why ${d.package} has no adjusted change`
  return d.series.normalized === null
    ? absent('notCovered', 'We adjust npm packages only, against a basket of npm packages.', name)
    : // The package's own windows can be whole while the basket's are not: say only what holds.
      absent(
        'notReadable',
        'No two full 28-day windows of this package against the npm basket on record.',
        name,
      )
}

/** Why a package has no share of the tracked SDK downloads. Null when it has one. */
export function downloadShareGap(d: DownloadWindows): Gap | null {
  if (d.share_28d !== null) return null
  const name = `Why ${d.package} has no share`
  return d.series.share === null
    ? absent(
        'notCovered',
        'The share is taken over each lab’s core SDK. This package isn’t one.',
        name,
      )
    : absent('notReadable', 'No full newest 28 days of the share on record.', name)
}
