// Checks behind this layer's number invariants (../invariants.ts): pure functions over the
// served payload, one line per row that breaks the rule.

import { callKey } from './forward-calls'

type KeyedCall = Pick<ForwardCallView, 'rule' | 'ticker' | 'metric' | 'period' | 'label'>

/** Forward calls that share a key with an earlier one: the first call on a key stands. */
export function repeatedForwardCalls(calls: readonly KeyedCall[]): string[] {
  const seen = new Map<string, number>()
  for (const c of calls) seen.set(callKey(c), (seen.get(callKey(c)) ?? 0) + 1)
  const out: string[] = []
  for (const c of calls) {
    const n = seen.get(callKey(c)) ?? 0
    if (n < 2) continue
    out.push(`${c.ticker} ${c.label} ×${n}`)
    seen.delete(callKey(c))
  }
  return out
}
