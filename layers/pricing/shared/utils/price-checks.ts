// Checks behind this layer's number invariants (layers/pricing/server/invariants.ts): pure
// functions over the served payload, one line per row that breaks the rule.

import type { PricesData } from '../types/prices'

type ListedPrices = Pick<PricesData, 'as_of'> & {
  rows: readonly Pick<
    PricesData['rows'][number],
    'entity_key' | 'removed' | 'fetched_at' | 'checked_at'
  >[]
}

const DAY_MS = 86_400_000

/**
 * Where the read time the listed prices carry is wrong. The home card and /prices both date
 * a price by its page's last read (`checked_at`, else `fetched_at`); the card once used
 * `fetched_at` alone, the day the price last changed, and looked weeks stale. So the newest
 * read must be within a day of the payload, and no row is checked before it changed.
 */
export function stalePriceReads(d: ListedPrices): string[] {
  const live = d.rows.filter((r) => !r.removed)
  const out = live
    .filter((r) => r.checked_at !== null && r.checked_at < r.fetched_at)
    .map((r) => `${r.entity_key}: checked ${r.checked_at}, before it changed ${r.fetched_at}`)
  if (!live.length || !d.as_of) return out
  const newest = live.map((r) => r.checked_at ?? r.fetched_at).reduce((a, b) => (b > a ? b : a))
  if (Date.parse(d.as_of) - Date.parse(newest) > DAY_MS) {
    out.push(`newest price page read ${newest}, payload as of ${d.as_of}`)
  }
  return out
}
