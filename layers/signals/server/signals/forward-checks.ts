// Checks behind this layer's number invariants (../invariants.ts): pure functions over the
// served payload, one line per row that breaks the rule.

import { callTitle } from '../../shared/utils/signals'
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
    out.push(`${c.ticker} ${callTitle(c)} ×${n}`)
    seen.delete(callKey(c))
  }
  return out
}

/**
 * Forward calls on one company that print the same title. A prints-rule call and a hand or
 * guidance call on one company, metric and period are two calls by callKey, and callTitle
 * names the prints one apart: two rows both titled "Micron revenue, Q1 FY2027" read as one
 * call recorded twice.
 */
export function sameTitledForwardCalls(calls: readonly KeyedCall[]): string[] {
  const titled = new Map<string, number>()
  for (const c of calls) {
    const title = `${c.ticker} ${callTitle(c)}`
    titled.set(title, (titled.get(title) ?? 0) + 1)
  }
  return [...titled].filter(([, n]) => n > 1).map(([title, n]) => `${title} ×${n}`)
}
