import type { ScopeEntry } from '#layers/core/server/pipeline/scopes'

// The status pages' share of the poll ticks (core's scopes.ts has the policy;
// server/registries/scopes.ts assembles the entries). An incident opens and
// resolves within the hour, so each page rides the fifteen-minute fast tick.
// Each is one small document. mistral-status is read from the Mac mini relay's
// copy (layers/core/server/pipeline/relay.ts), which refreshes every 30 minutes.
const STATUS_SOURCES: readonly string[] = [
  'openai-status',
  'openai-status-feed',
  'anthropic-status',
  'google-cloud-status',
  'mistral-status',
  'deepseek-status',
  'deepseek-status-atom',
  'xai-status',
]

/** The status pages' share of the fast tick (server/registries/scopes.ts). */
export const STATUS_SCOPE: ScopeEntry = { sources: STATUS_SOURCES }
