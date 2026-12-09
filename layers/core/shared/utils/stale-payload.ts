// A payload route that cannot read D1 answers with its last good payload
// (layers/core/server/utils/terminal-cache.ts › freshOrLastGood), and so does
// one read just after the stamp moved, while the new payload is computed behind
// the response (cachedTerminal › standIn). The payload
// keeps its own older `as_of`, and three things keep it from passing as current:
// the JSON response is `no-store` and names that `as_of` in STALE_PAYLOAD_HEADER,
// a page rendered from one is never kept by the HTML cache (DEGRADED_HEADER),
// and TerminalPage says which hour part of the page is from.
//
// TerminalPage learns of one by two roads. A server render lists them on its
// `event.context` (STALE_PAYLOADS_CONTEXT). In the browser, where a page reached
// by a link makes its own requests, the header is read off each response
// (app/plugins/stale-payloads.client.ts) into a staleTracker.

/** On a JSON response that is the route's last good payload: that payload's `as_of`. */
export const STALE_PAYLOAD_HEADER = 'x-payload-stale'

/** The header's value: a payload with no `as_of` is still named. */
export const staleHeaderValue = (asOf: string | null): string => asOf ?? 'unknown'

/** The `as_of` a header value names, or null for a payload that carried none. */
export const staleHeaderAsOf = (value: string): string | null =>
  value === 'unknown' ? null : value

/** The useState key of the list TerminalPage shows its notice from. */
export const STALE_PAYLOADS_STATE = 'stale-payloads'

/**
 * The `event.context` key a page render lists its fallback payloads under, one
 * `as_of` each. Nuxt hands the render's context to every request the page makes
 * in-process, so the array the render put there is the one the routes push to.
 */
export const STALE_PAYLOADS_CONTEXT = 'stalePayloads'

/**
 * On the cache warm's render requests, whose payloads must all be this stamp's.
 * Nuxt forwards a render's request headers to the requests the page makes
 * in-process, which is where serveTerminal reads it. A reader who sends it gets
 * only what every reader got before stand-ins: a compute in the request.
 */
export const WARM_RENDER_HEADER = 'x-cache-warm'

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

/**
 * The browser's list of fallback stamps, kept true to the page on screen
 * across client-side navigations. `shown` is what TerminalPage reads.
 *
 * A link click fetches the next page's data while the last page is still
 * drawn, so those stamps wait in `incoming` and replace the list only when the
 * next page's TerminalPage sets up (`land`). Before that the last page keeps
 * its own notice, and after it a late answer (a lazy panel, a refetch) joins
 * the page it belongs to.
 */
export function staleTracker(shown: { value: (string | null)[] }) {
  let incoming: (string | null)[] | null = null
  return {
    /** A navigation to another page began: what answers from now on is that page's. */
    begin(): void {
      incoming = []
    },
    /** A response was a last good payload with this `as_of`. */
    note(asOf: string | null): void {
      if (incoming) incoming.push(asOf)
      else shown.value = [...shown.value, asOf]
    },
    /** The page navigated to is being drawn: show what its requests listed, and nothing of the last page's. */
    land(): void {
      if (!incoming) return
      shown.value = incoming
      incoming = null
    },
  }
}
