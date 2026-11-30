import type { ScopeEntry } from '#layers/core/server/pipeline/scopes'

// A model launch lands on these pages first: the vendor's own price list and
// catalog. On the hourly survey alone a launch could sit unreported for most
// of an hour; on the edgar tick it waits at most 30 minutes (and the
// five-minute tripwire catches most sooner). Each is one small document hashed
// against the last, so an unchanged re-fetch diffs to zero.
const LAUNCH_SOURCES: readonly string[] = [
  'openai-models-md',
  'openai-pricing-md',
  'anthropic-models-md',
  'anthropic-pricing-md',
  'xai-models-md',
  'google-pricing-html',
  'google-models-md',
  'meta-models-md',
  'meta-pricing-md',
  'mistral-models-md',
  'mistral-pricing-md',
  'deepseek-pricing-md',
  'alibaba-pricing-html',
  'alibaba-models-html',
  'moonshot-models-md',
]

/** The catalogs' share of the edgar tick (server/registries/scopes.ts). */
export const LAUNCH_SCOPE: ScopeEntry = { sources: LAUNCH_SOURCES }

/**
 * The fifteen-minute fast tick: OpenRouter's model list (a cross-check, never
 * a source of record, so it has no place on the edgar tick) and Meta's
 * per-model availability pages, the join table for meta-models-md.
 */
export const PRICING_FAST_SCOPE: ScopeEntry = {
  sources: ['openrouter-models', 'meta-muse-wonder-md', 'meta-muse-spark-md', 'meta-muse-ember-md'],
}

/**
 * The derived per-model pages ride the survey's six-hourly ticks: they add
 * context windows to a SKU the catalogs above already announced, they number
 * about seventy, and developers.openai.com turned the Worker away for half a
 * day when they ran every six hours (#698).
 */
export const PRICING_SIX_HOURLY: ScopeEntry = { prefixes: ['openai-model-md-', 'google-model-md-'] }
