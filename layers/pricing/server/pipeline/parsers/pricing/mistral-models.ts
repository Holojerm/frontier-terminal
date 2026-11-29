import {
  registerParser,
  VendorMdPricingOutput,
  type PriceRow,
  type Provenance,
} from '#layers/core/server/utils/contracts'
import { fixtureProvenance } from '#layers/core/server/utils/fixture-provenance'
import { apiName, isThirdParty, listedModels } from './mistral-catalog'

// mistral-models-md — https://docs.mistral.ai/models (the id predates the move off models.md)
// Catalog parser: prints no prices (they come from mistral-pricing-md), so every price field
// stays null. Reads the listed models from the page's model records (mistral-catalog.ts); the
// deprecated-and-retired list is not a catalog. A model with no API name (Shieldstral,
// Timestral) is not callable and is skipped, as are the models Mistral resells.

const STATUS: Record<string, string> = {
  ga: 'GA',
  publicPreview: 'Public Preview',
}

/** 1000000 -> "1M", 256000 -> "256k": the page's own shorthand for its context column. */
export function contextLabel(tokens: number | null): string | null {
  if (tokens === null) return null
  if (tokens % 1_000_000 === 0) return `${tokens / 1_000_000}M`
  if (tokens % 1_000 === 0) return `${tokens / 1_000}k`
  return String(tokens)
}

// One-argument calls read the fixture's provenance, keeping the determinism gate byte-identical.
export function parseMistralModelsMd(
  text: string,
  prov: Provenance = fixtureProvenance('mistral-models-md'),
) {
  const rows: PriceRow[] = []
  for (const m of listedModels(text)) {
    if (isThirdParty(m)) continue
    const slug = apiName(m)
    if (!slug) continue
    rows.push({
      provider: 'mistral',
      model_slug: slug,
      tier: null,
      context_window: contextLabel(m.contextWindow),
      input_per_mtok: null, // page prints no prices — stays null, never guessed
      cached_input_per_mtok: null,
      output_per_mtok: null,
      currency: 'USD',
      effective_from: null,
      effective_until: null,
      notes: `${m.name}; ${STATUS[m.status]}`,
      ...prov,
    })
  }
  if (rows.length === 0) throw new Error('no current model with an API name found')

  rows.sort((a, b) => (a.model_slug < b.model_slug ? -1 : a.model_slug > b.model_slug ? 1 : 0))
  return VendorMdPricingOutput.parse({ rows })
}

registerParser({
  name: 'mistral-models-md',
  lane: 'vendor-md',
  fixturePath: 'fixtures/pricing/mistral-models.html',
  sideFixturePaths: [],
  schema: VendorMdPricingOutput,
  parse: (text) => parseMistralModelsMd(text),
})
