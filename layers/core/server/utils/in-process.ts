// A request the Worker makes to itself keeps the platform of the one it serves.
//
// Nuxt renders a page by calling the page's API routes in-process, and the request it
// builds for each carries only `event.context`: no `runtime`, no `waitUntil`. So inside a
// render every API route silently lost both. rateLimit() found no native binding and
// wrote a D1 row per call, and `event.waitUntil(…)` did nothing, so KV writes, the
// recompute behind a stand-in and the ops report were dropped when the page was sent.
// On 2026-12-21 those writes were 205 of the 479 D1 statements traced in a burst (#744).
//
// Set by plugins/in-process.ts on every request. A client cannot set `event.context`.

const PLATFORM = 'platformRequest'

/** The fields the Worker's fetch handler adds to the request it hands Nitro. */
export interface PlatformRequest {
  runtime?: unknown
  waitUntil?: (promise: Promise<unknown>) => void
}

interface PlatformEvent {
  req: PlatformRequest
  context: Record<string, unknown>
}

/** Remembers the outer request on the context its in-process calls copy, and gives such a call what it lacks. */
export function inheritPlatform(event: PlatformEvent): void {
  const outer = event.context[PLATFORM] as PlatformRequest | undefined
  if (!outer) {
    event.context[PLATFORM] = event.req
    return
  }
  if (outer === event.req) return
  event.req.runtime ??= outer.runtime
  event.req.waitUntil ??= outer.waitUntil?.bind(outer)
}

/** Whether this request was made by the Worker while it served another: a page render's API call. */
export function isInProcess(event: Pick<PlatformEvent, 'req' | 'context'>): boolean {
  const outer = event.context[PLATFORM]
  return outer !== undefined && outer !== event.req
}
