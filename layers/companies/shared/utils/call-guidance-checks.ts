// Checks behind this layer's number invariants (layers/companies/server/invariants.ts):
// pure functions over the served payload, one line per row that breaks the rule.

import { callGuided, callValue, callWhat } from './call-guidance'
import type { CallStatement } from './call-guidance'

type GuidedFigure = Pick<
  CallStatement,
  'ticker' | 'call_date' | 'metric' | 'segment' | 'bound' | 'low' | 'high' | 'unit'
>

/** Guided ranges that run backwards, or print the same figure at both ends. */
export function unreadableGuidanceRanges(statements: readonly GuidedFigure[]): string[] {
  const out: string[] = []
  for (const s of statements) {
    if (s.low === s.high) continue
    const where = `${s.ticker} ${s.call_date} ${callWhat(s)}`
    if (s.low > s.high) out.push(`${where}: low ${s.low} above high ${s.high}`)
    else if (callValue(s.low, s.unit) === callValue(s.high, s.unit))
      out.push(`${where}: prints "${callGuided(s)}"`)
  }
  return out
}
