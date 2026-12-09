// Spools stale answers for the fleet board. A last-good payload is a 200, so the
// error plugin never sees it: before this, a D1 overload that readers were shielded
// from left nothing in ops_events, and the overload could only be found in Workers logs.

export const STALE_PAYLOAD_KIND = 'stale_payload_served'

/** One row per isolate per window: an overload turns every route stale in the same second. */
export const STALE_REPORT_INTERVAL_MS = 10 * 60_000

/**
 * How long the write waits after the response. D1 refuses for a ten-second
 * window; an insert sent inside it is refused too.
 */
export const STALE_REPORT_DELAY_MS = 12_000

/**
 * Counts stale answers and hands back a write when one is due: the first in a
 * window, carrying how many were answered since the last write.
 */
export function staleReporter(
  record: (detail: string) => Promise<void>,
  now: () => number = Date.now,
) {
  let last: number | undefined
  let since = 0
  return {
    note(route: string, error: string): (() => Promise<void>) | null {
      since += 1
      const at = now()
      if (last !== undefined && at - last < STALE_REPORT_INTERVAL_MS) return null
      last = at
      const answered = since
      since = 0
      return () =>
        record(`${answered} answered from the last good payload, newest ${route}: ${error}`)
    },
  }
}
