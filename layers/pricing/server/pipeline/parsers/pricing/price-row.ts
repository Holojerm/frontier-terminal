// The PriceRow every pricing parser builds: USD, with each field the page doesn't print left null.

import {
  VendorMdPricingOutput,
  modelKey,
  type PriceRow,
  type Provenance,
} from '../../../../../core/server/utils/contracts'

/** A row for `model_slug` read from `prov`, null but for `printed`. */
export function priceRow<P extends PriceRow['provider']>(
  provider: P,
  model_slug: string,
  prov: Provenance,
  printed: Partial<Omit<PriceRow, 'provider' | 'model_slug' | 'currency'>> = {},
): PriceRow & { provider: P } {
  return {
    provider,
    model_slug,
    tier: null,
    context_window: null,
    input_per_mtok: null,
    cached_input_per_mtok: null,
    output_per_mtok: null,
    currency: 'USD',
    effective_from: null,
    effective_until: null,
    notes: null,
    ...prov,
    ...printed,
  }
}

/**
 * One row per key, sorted by key. The same key printed twice at the same prices (a model in two
 * sections of one page) is one row; at different prices it is a page we cannot read without
 * choosing, so it throws, as it does for a page with no rows.
 */
export function finishPriceRows(rows: readonly PriceRow[], what: string): { rows: PriceRow[] } {
  const byKey = new Map<string, PriceRow>()
  for (const r of rows) {
    const key = modelKey(r.provider, r.model_slug, r.tier)
    const held = byKey.get(key)
    if (!held) byKey.set(key, r)
    else if (
      held.input_per_mtok !== r.input_per_mtok ||
      held.cached_input_per_mtok !== r.cached_input_per_mtok ||
      held.output_per_mtok !== r.output_per_mtok
    ) {
      throw new Error(`${what}: ${key} printed twice at different prices`)
    }
  }
  if (byKey.size === 0) throw new Error(`${what}: no token price rows`)
  const sorted = [...byKey].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, r]) => r)
  return VendorMdPricingOutput.parse({ rows: sorted })
}
