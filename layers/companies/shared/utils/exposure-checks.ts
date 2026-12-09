// Checks behind this layer's number invariants (layers/companies/server/invariants.ts):
// pure functions over the served payload, one line per row that breaks the rule.

import { capexHeadline } from './exposure-summary'
import type { CapexQuarter } from './exposure-summary'
import type { ExposureData } from './terminal-exposure'

type CapexInputs = Pick<ExposureData, 'filers' | 'series'>

/**
 * Where the capex headline (capexHeadline, read by the home card and /exposure) leaves out a
 * filer the payload lists, in the newest quarter or the one a year before it. The home card
 * once added four filers while /exposure added five.
 */
export function capexHeadlineGaps(d: CapexInputs): string[] {
  const listed = d.filers.map((f) => f.ticker)
  if (!listed.length) return []
  const head = capexHeadline(d.series)
  if (!head) return [`no quarter holds all ${listed.length} filers`]
  const without = (q: CapexQuarter) =>
    listed.filter((t) => !q.filers.some((f) => f.ticker === t)).join(', ')
  const out: string[] = []
  const now = without(head.quarter)
  if (now) out.push(`quarter to ${head.quarter.end}: adds up without ${now}`)
  if (!head.prior) {
    out.push(`quarter to ${head.quarter.end}: no quarter a year before to measure the change on`)
  } else {
    const before = without(head.prior)
    if (before) out.push(`quarter to ${head.prior.end}: adds up without ${before}`)
  }
  return out
}
