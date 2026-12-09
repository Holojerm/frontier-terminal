// Checks behind this layer's number invariants (layers/models/server/invariants.ts): pure
// functions over the served payloads, one line per row that breaks the rule.

import type { PriceRowView } from '../../../pricing/shared/types/prices'
import type { ReleaseView } from '../types/releases'

type Launch = Pick<
  ReleaseView,
  'entity_key' | 'first_seen_at' | 'input_per_mtok' | 'output_per_mtok'
>
type Priced = Pick<PriceRowView, 'entity_key' | 'delta'>

/**
 * Releases that list a price the SKU only moved to after it was first seen. /releases showed
 * Gemini 4 Carbon launching at the $4/$20 its page scheduled for three weeks later. Read from
 * the SKU's newest price change on /prices: a release that matches the price after a later
 * change, and not the one before it, was not the price in force at launch.
 */
export function releasesAtLaterPrice(
  releases: readonly Launch[],
  prices: readonly Priced[],
): string[] {
  const deltaOf = new Map(prices.map((p) => [p.entity_key, p.delta]))
  const out: string[] = []
  for (const r of releases) {
    const d = deltaOf.get(r.entity_key)
    if (!d || d.change_type !== 'modified' || d.detected_at <= r.first_seen_at) continue
    const sides = [
      { side: 'input', listed: r.input_per_mtok, before: d.input_before, after: d.input_after },
      { side: 'output', listed: r.output_per_mtok, before: d.output_before, after: d.output_after },
    ]
    for (const s of sides) {
      // A price first printed hours after the listing is the launch price (before is null).
      if (s.before === null || s.before === s.after || s.listed !== s.after) continue
      out.push(
        `${r.entity_key}: first seen ${r.first_seen_at.slice(0, 10)} at ${s.side} $${s.listed}, the price it moved to from $${s.before} on ${d.detected_at.slice(0, 10)}`,
      )
    }
  }
  return out
}
