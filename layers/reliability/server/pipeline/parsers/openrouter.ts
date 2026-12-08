import {
  registerParser,
  OpenRouterOutput,
  type Provenance,
  type Provider,
} from '../../../../core/server/utils/contracts'
import { fixtureProvenance } from '../../../../core/server/utils/fixture-provenance'

// OpenRouter model list: CROSS-CHECK ONLY, never source of record (sources.yaml: third-party
// restatement, no drift SLA, thin xAI coverage of 6 SKUs vs 20+ vendor-side). Downstream
// compares these rows against vendor-stated prices to detect drift; no price from here is
// ever presented as a provider's own word.

const SOURCE_ID = 'openrouter-models'

const prefixToProvider: Record<string, Provider> = {
  openai: 'openai',
  anthropic: 'anthropic',
  google: 'google',
  'x-ai': 'xai',
  // Meta publishes under two prefixes: its API models (meta/muse-*) and the
  // open-weight Llama line (meta-llama/*), which third parties serve.
  meta: 'meta',
  'meta-llama': 'meta',
  mistralai: 'mistral',
  deepseek: 'deepseek',
  // Alibaba's Qwen models publish under qwen/*; no alibaba/* id is listed.
  qwen: 'alibaba',
  moonshotai: 'moonshot',
}

/** The lab behind an OpenRouter id ("anthropic/claude-…") from its prefix; anything else
 * (other vendors, and the rankings' aggregated `other` row, which has no prefix at all) is
 * 'other'. Shared with the rankings parser so the two OpenRouter feeds cannot map a prefix
 * differently. A leading `~` marks OpenRouter's moving "latest" aliases (`~x-ai/grok-latest`),
 * which belong to the same lab. */
export function providerOfOpenRouterId(id: string): Provider {
  return prefixToProvider[id.replace(/^~/, '').split('/')[0] ?? ''] ?? 'other'
}

interface OrModel {
  id: string
  context_length?: number | null
  pricing?: { prompt?: string | null; completion?: string | null } | null
}

// OpenRouter prints prices as decimal strings in USD per single token (the schema fields say
// per_tok; unit conversion is normalize-stage work, not parse-stage). "-1" marks dynamic
// routing ("no fixed price") → null, not a price.
function toPerTok(value: string | null | undefined): number | null {
  if (value == null) return null
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : null
}

// One-argument calls read the fixture's provenance, keeping the determinism gate byte-identical.
export function parseOpenRouter(
  fixtureText: string,
  prov: Provenance = fixtureProvenance(SOURCE_ID),
) {
  const { source_url, fetched_at } = prov
  const models = (JSON.parse(fixtureText) as { data: OrModel[] }).data
  const rows = models
    .map((m) => ({
      or_model_id: m.id,
      provider: providerOfOpenRouterId(m.id),
      prompt_per_tok: toPerTok(m.pricing?.prompt),
      completion_per_tok: toPerTok(m.pricing?.completion),
      context_length: typeof m.context_length === 'number' ? m.context_length : null,
      source_url,
      fetched_at,
    }))
    // Sorted by or_model_id (unique in source) for the determinism gate.
    .sort((a, b) => (a.or_model_id < b.or_model_id ? -1 : a.or_model_id > b.or_model_id ? 1 : 0))
  return OpenRouterOutput.parse({ rows })
}

registerParser({
  name: SOURCE_ID,
  fixturePath: 'fixtures/pricing/openrouter-models.json',
  sideFixturePaths: [],
  schema: OpenRouterOutput,
  parse: (text) => parseOpenRouter(text),
})
