// A payload route that cannot read D1 answers with its last good payload
// (layers/core/server/utils/terminal-cache.ts › freshOrLastGood). The payload
// keeps its own older `as_of`, and three things keep it from passing as current:
// the JSON response is `no-store` and names that `as_of` in STALE_PAYLOAD_HEADER,
// a page rendered from one is never kept by the HTML cache (DEGRADED_HEADER),
// and TerminalPage says which hour part of the page is from.

/** On a JSON response that is the route's last good payload: that payload's `as_of`. */
export const STALE_PAYLOAD_HEADER = 'x-payload-stale'

/**
 * The `event.context` key a page render lists its fallback payloads under, one
 * `as_of` each. Nuxt hands the render's context to every request the page makes
 * in-process, so the array the render put there is the one the routes push to.
 */
export const STALE_PAYLOADS_CONTEXT = 'stalePayloads'

/** A payload's own `as_of`, or null for one that carries none. */
export function payloadAsOf(payload: unknown): string | null {
  const asOf = (payload as { as_of?: unknown } | null)?.as_of
  return typeof asOf === 'string' ? asOf : null
}

/** The oldest of a render's fallback stamps: what the page's notice names. */
export function oldestAsOf(stamps: readonly (string | null)[]): string | null {
  const known = stamps.filter((s): s is string => s !== null)
  return known.length > 0 ? known.reduce((a, b) => (b < a ? b : a)) : null
}
