import {
  registerParser,
  VendorMdPricingOutput,
  type PriceRow,
  type Provenance,
} from '#layers/core/server/utils/contracts'
import { fixtureProvenance } from '#layers/core/server/utils/fixture-provenance'
import {
  apiName,
  familyHeading,
  isThirdParty,
  listedModels,
  type MistralModel,
} from './mistral-catalog'

// mistral-pricing-md — https://docs.mistral.ai/inference/pricing (the id predates the move off
// pricing.md). Reads the listed models' price lines from the page's model records
// (mistral-catalog.ts). Only the per-million-token lines are prices this terminal compares. OCR
// (per 1000 pages), audio (per minute) and TTS (per million characters) lines are recognised and
// dropped, so a model with none of the token lines is skipped and Voxtral Small keeps only its
// token lines. Every line must be one of those shapes: a new unit fails the parse rather than
// vanishing. The free moderation model prints a $0 input line with no output side, so it is not
// a comparable SKU; the models Mistral resells are skipped.

const TOKEN_UNIT = '/M Tokens'
const OTHER_UNITS = new Set(['/Min', '/1000 Pages', '/1000 Annotated Pages', '/M Chars'])
const TOKEN_LABELS = ['Input', 'Cached input', 'Output'] as const

type TokenLabel = (typeof TOKEN_LABELS)[number]

/** Token prices from one model's price lines; null when it prints none. */
function tokenPrices(m: MistralModel): Map<TokenLabel, number> | null {
  const out = new Map<TokenLabel, number>()
  for (const p of m.pricing ?? []) {
    if (p.unit !== null && OTHER_UNITS.has(p.unit)) continue
    const label = p.label as TokenLabel
    if (p.unit !== TOKEN_UNIT || !TOKEN_LABELS.includes(label) || p.priceUsd === null) {
      throw new Error(`${m.name}: unrecognized price line: ${p.label} ${p.priceUsd} ${p.unit}`)
    }
    if (out.has(label)) throw new Error(`${m.name}: two "${label}" prices`)
    out.set(label, p.priceUsd)
  }
  if (out.size === 0) return null
  if (!out.has('Input')) throw new Error(`${m.name}: token prices with no Input line`)
  return out
}

// One-argument calls read the fixture's provenance, keeping the determinism gate byte-identical.
export function parseMistralPricingMd(
  text: string,
  prov: Provenance = fixtureProvenance('mistral-pricing-md'),
) {
  const rows: PriceRow[] = []
  for (const m of listedModels(text)) {
    const family = familyHeading(m)
    if (isThirdParty(m) || m.isFree) continue
    const slug = apiName(m)
    if (!slug) {
      // Shieldstral and Timestral print neither an API name nor a price.
      if ((m.pricing ?? []).length > 0) throw new Error(`${m.name}: priced row with no API name`)
      continue
    }
    const prices = tokenPrices(m)
    if (!prices) continue
    rows.push({
      provider: 'mistral',
      model_slug: slug,
      tier: null,
      context_window: null, // catalog field: mistral-models-md
      input_per_mtok: prices.get('Input')!,
      cached_input_per_mtok: prices.get('Cached input') ?? null,
      output_per_mtok: prices.get('Output') ?? null, // embeddings print no output price
      currency: 'USD',
      effective_from: null,
      effective_until: null,
      notes: `${m.name}; ${family}`,
      ...prov,
    })
  }
  if (rows.length === 0) throw new Error('no token-priced model found')

  rows.sort((a, b) => (a.model_slug < b.model_slug ? -1 : a.model_slug > b.model_slug ? 1 : 0))
  return VendorMdPricingOutput.parse({ rows })
}

registerParser({
  name: 'mistral-pricing-md',
  lane: 'vendor-md',
  fixturePath: 'fixtures/pricing/mistral-pricing.html',
  sideFixturePaths: [],
  schema: VendorMdPricingOutput,
  parse: (text) => parseMistralPricingMd(text),
})
