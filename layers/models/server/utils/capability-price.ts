// The join key between a capability row and the price catalog: the price row a model on
// Epoch's index is sold under, or the reason there is none. The matching is pricing's
// (layers/pricing/server/utils/sku-match.ts); this file reads Epoch's names into what that
// matcher asks, holds the few names no rule reads, and says why a model has no row.

import {
  isPricedSku,
  isStandardSku,
  bestSku,
  modelMatcher,
  modelName,
  type ModelName,
  type SkuPrice,
} from '#layers/pricing/server/utils/sku-match'
import type { CapabilityRow, PriceGap, PriceLink } from '../../shared/types/capability'

const MONTH_TAG = /^(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.? \d{4}$/i

/**
 * Epoch's name for a model, as the matcher reads it. Epoch puts three things in brackets:
 * the month of a dated snapshot ("GPT-4o (Nov 2024)"), which marks the row a snapshot and
 * is not part of the name; the open model a hosted one serves ("Qwen 3.5 Flash (hosted
 * 35B-A3B)"), which the lab doesn't print in its slug; and a part of the name itself
 * ("Qwen3.8 Max (0902)", "Qwen 3.6 Max (Preview)", "Qwen2.5-Coder (7B)"), which stays.
 */
export function epochModelName(model: string): { name: ModelName; snapshot: boolean } {
  let snapshot = false
  const text = model.replace(/\(([^)]*)\)/g, (_, inside: string) => {
    const kept: string[] = []
    for (const part of inside.split(',').map((p) => p.trim())) {
      if (MONTH_TAG.test(part)) snapshot = true
      else if (!/^hosted\b/i.test(part)) kept.push(part)
    }
    return ` ${kept.join(' ')} `
  })
  return { name: modelName(text), snapshot }
}

/**
 * Names no rule reads, by lab and Epoch's exact name, each to the slug the lab prices it
 * under. Keep it short: an entry is a claim someone checked by hand, and it goes stale
 * when the lab renames the model. The test in layers/models/test/capability-price.test.ts
 * holds every entry to a priced row of the fixture catalog.
 */
export const PRICE_SLUG_OVERRIDES: Readonly<Record<string, string>> = {
  // xAI sells Grok 4.20 as three slugs stamped 0309 (reasoning, non-reasoning, multi-agent)
  // and none named plain grok-4.20. Epoch scores the reasoning model, and all three list
  // the same price.
  'xai:Grok 4.20': 'grok-4.20-0309-reasoning',
}

type Asker = Pick<CapabilityRow, 'model' | 'lab' | 'released' | 'weights' | 'accessibility'>

const NO_LINK = (gap: PriceGap): PriceLink => ({
  price_key: null,
  price_match: null,
  price_gap: gap,
})

/** Pure: each row's price link, keyed by Epoch's model name. */
export function capabilityPrices(
  rows: readonly Asker[],
  catalog: readonly SkuPrice[],
): Map<string, PriceLink> {
  const match = modelMatcher(catalog)
  const sells = new Set(catalog.filter(isPricedSku).map((r) => r.provider))
  const named = rows.map((row) => ({ row, ...epochModelName(row.model) }))

  // The newest release under each name and of each line, per lab. A preview never takes
  // an undated row, so it doesn't hold one against the release that does.
  const newest = new Map<string, string>()
  const later = (key: string, released: string) => {
    if (released > (newest.get(key) ?? '')) newest.set(key, released)
  }
  for (const { row, name } of named) {
    if (name.staged) continue
    later(`${row.lab} base ${name.base}`, row.released)
    later(`${row.lab} line ${name.line}`, row.released)
  }

  const out = new Map<string, PriceLink>()
  for (const { row, name, snapshot } of named) {
    const slug = PRICE_SLUG_OVERRIDES[`${row.lab}:${row.model}`]
    if (slug !== undefined) {
      const sku = bestSku(
        catalog.filter(
          (r) =>
            r.provider === row.lab && r.model_slug === slug && isStandardSku(r) && isPricedSku(r),
        ),
      )
      out.set(
        row.model,
        sku
          ? { price_key: sku.entity_key, price_match: 'curated', price_gap: null }
          : NO_LINK(sells.has(row.lab) ? 'unlisted' : 'no_price_list'),
      )
      continue
    }
    const found = match({
      provider: row.lab,
      name,
      released: row.released,
      snapshot,
      newest: row.released >= (newest.get(`${row.lab} base ${name.base}`) ?? ''),
      newestOfLine: row.released >= (newest.get(`${row.lab} line ${name.line}`) ?? ''),
    })
    if (found.sku) {
      out.set(row.model, {
        price_key: found.sku.entity_key,
        price_match: found.kind,
        price_gap: null,
      })
      continue
    }
    out.set(row.model, NO_LINK(gapOf(row, found.miss, sells.has(row.lab))))
  }
  return out
}

/** Why a row has no price row, most specific cause first. */
function gapOf(
  row: Asker,
  miss: 'preview' | 'earlier' | 'unpriced' | 'unlisted',
  sells: boolean,
): PriceGap {
  if (!sells) return 'no_price_list'
  if (miss === 'unpriced') return 'unpriced'
  if (miss === 'preview') return 'preview'
  if (miss === 'earlier') return 'earlier_release'
  if (/unreleased|no api/i.test(row.accessibility)) return 'no_api'
  if (row.weights === 'open') return 'open_weights'
  return 'unlisted'
}
