import {
  registerParser,
  VendorMdPricingOutput,
  modelKey,
  type PriceRow,
  type Provenance,
} from '../../../../../core/server/utils/contracts'
import { fixtureProvenance } from '../../../../../core/server/utils/fixture-provenance'
import { tableAfterHeading, usdAmount } from './md-table'
import { priceRow } from './price-row'

// xai-models-md — https://docs.grok.com/developers/models.md
// "### Text API Pricing" only: it is the $/MTok table. xAI prints DUAL rows per long-context
// model, "(< 200k prompt tokens)" and "(≥ 200k prompt tokens)", kept as two rows under the
// same model_slug with tier "standard" / "long_context"; modelKey(provider, slug, tier) keeps
// them distinct, never collapsed or averaged. The Imagine ($/image, $/sec) and Voice ($/min,
// $/hr, $/1M chars) tables are not $/MTok token pricing and are not parsed into PriceRow.
//
// A launch can print a tag and its own threshold, "grok-5-beta (Beta) (< 256k prompt tokens)"
// (#1191): the tag stays out of the slug and, with a threshold other than 200k, goes in notes.
// A promotional cell prints "$1.00 (list price $2.00)": the list price is stored and the
// promotional rates are noted, as alibaba-pricing and meta-pricing do.

// "grok-4.6 (< 200k prompt tokens)" | "grok-5-beta (Beta) (< 256k prompt tokens)"
const DUAL_ROW = /^(\S+?)(?: \(([A-Za-z]+)\))? \((<|≥) (\d+k) prompt tokens\)$/u
const DEFAULT_THRESHOLD = '200k'
// "$2.00" | "$1.00 (list price $2.00)"
const PRICE_CELL = /^(\$\d+(?:\.\d+)?)(?: \(list price (\$\d+(?:\.\d+)?)\))?$/u

function price(cell: string): { usd: number; promo: string | null } {
  const m = cell.trim().match(PRICE_CELL)
  if (!m) throw new Error(`unrecognized xAI price cell: ${cell}`)
  return m[2] ? { usd: usdAmount(m[2]), promo: m[1]! } : { usd: usdAmount(m[1]!), promo: null }
}

// One-argument calls read the fixture's provenance, keeping the determinism gate byte-identical.
export function parseXaiModelsMd(
  text: string,
  prov: Provenance = fixtureProvenance('xai-models-md'),
) {
  const table = tableAfterHeading(text, '### Text API Pricing')

  const rows: PriceRow[] = []
  for (const cells of table.slice(1)) {
    if (cells.length < 5) throw new Error(`text pricing row has ${cells.length} cells`)
    const m = cells[0]!.match(DUAL_ROW)
    if (!m) throw new Error(`unrecognized xAI model cell: ${cells[0]}`)
    const [, slug, tag, side, threshold] = m
    const input = price(cells[2]!)
    const cached = price(cells[3]!)
    const output = price(cells[4]!)
    const promos = [input.promo, cached.promo, output.promo]
    if (promos.some((p) => p !== null) && promos.some((p) => p === null)) {
      throw new Error(`xAI row prints a list price on some cells only: ${cells[0]}`)
    }
    const notes = [
      tag ?? null,
      threshold === DEFAULT_THRESHOLD ? null : `long-context threshold ${threshold} prompt tokens`,
      input.promo
        ? `list price shown; promotional rates at the read: input ${input.promo}, cached input ${cached.promo}, output ${output.promo}`
        : null,
    ].filter((n): n is string => n !== null)
    rows.push(
      priceRow('xai', slug!, prov, {
        tier: side === '<' ? 'standard' : 'long_context',
        context_window: cells[1]!, // as printed ("500k", "1M", "256k")
        input_per_mtok: input.usd,
        cached_input_per_mtok: cached.usd,
        output_per_mtok: output.usd,
        notes: notes.length > 0 ? notes.join('; ') : null,
      }),
    )
  }

  rows.sort((a, b) => {
    const ka = modelKey(a.provider, a.model_slug, a.tier)
    const kb = modelKey(b.provider, b.model_slug, b.tier)
    return ka < kb ? -1 : ka > kb ? 1 : 0
  })
  return VendorMdPricingOutput.parse({ rows })
}

registerParser({
  name: 'xai-models-md',
  fixturePath: 'fixtures/pricing/xai-models.md',
  sideFixturePaths: [],
  schema: VendorMdPricingOutput,
  parse: (text) => parseXaiModelsMd(text),
})
