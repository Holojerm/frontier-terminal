import type { ScopeEntry } from '#layers/core/server/pipeline/scopes'

// OpenRouter's rankings hold one row per model per UTC day, so an hourly read
// adds no row a six-hourly one misses (core's scopes.ts › SIX_HOURLY_ENTRIES).
export const ADOPTION_SIX_HOURLY: ScopeEntry = { sources: ['openrouter-rankings-daily'] }
