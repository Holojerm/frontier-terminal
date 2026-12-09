// A page whose data request failed still renders as a 200: TerminalPage shows
// "Part of this page didn't load" over the panels that did. That document is
// true for one moment only, so nothing may keep it. On 2026-12-09 D1 refused
// reads for a few seconds during a poll, the front page rendered with 13 of its
// 19 requests failed, and the HTML cache served that copy to every reader at the
// data centre until the next poll moved its key.
//
// A page with a panel drawn from a route's last good payload (stale-payload.ts)
// is the same case: its numbers are older than the stamp in its cache key.
//
// The app marks such a render with DEGRADED_HEADER
// (layers/core/app/plugins/degraded-render.server.ts). The HTML cache refuses to
// store it (layers/core/server/utils/html-cache.ts › isStorableResponse) and the
// cache warm counts it as a failure (layers/core/server/utils/cache-warm.ts ›
// warmedStatus).

/** On a document rendered with at least one data request that failed or was answered with a last good payload. */
export const DEGRADED_HEADER = 'x-render-degraded'

/** The header's value when a data request failed. */
export const DEGRADED_FAILED = '1'

/** Its value when every request answered and some with a last good payload: every number on the page is true as of its own stamp. */
export const DEGRADED_STALE = 'stale'

/**
 * Whether a useFetch error left the page without data it should have: a 5xx, a
 * 429, or no answer at all. Any other 4xx is the page asking for something that
 * is not there, which renders the same until the data changes, and a change
 * moves the cache key anyway.
 */
export function isDegradingError(error: unknown): boolean {
  if (error === null || error === undefined) return false
  const { statusCode, status } = error as { statusCode?: unknown; status?: unknown }
  const code = Number(statusCode ?? status)
  if (!Number.isInteger(code) || code < 100) return true
  return code >= 500 || code === 429
}

/** Whether any of a render's data requests (Nuxt's `payload._errors`) failed that way. */
export function isDegradedRender(errors: Record<string, unknown> | null | undefined): boolean {
  return Object.values(errors ?? {}).some(isDegradingError)
}
