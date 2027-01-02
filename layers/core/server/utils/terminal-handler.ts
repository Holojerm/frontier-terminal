// What every terminal API route does around its answer: read the published set
// (published-read.ts) or the version that stands for `as_of` (version-read.ts), refuse `as_of`
// where there are none, and set the headers. Nothing here reads D1.

import { db } from '@nuxthub/db'
import type { H3Event } from 'nitro/h3'

import type { PayloadTypes } from '#server/registries/payloads'

/** A minute fresh at the edge, then up to four more served stale while revalidating. The KV entry is keyed by the data stamp, so it never outlives the data. */
export const TERMINAL_CACHE_CONTROL = 'public, max-age=60, stale-while-revalidate=240'

/** Why each route that cannot answer `as_of` cannot, keyed by its cache name. */
const AS_OF_REFUSALS: Readonly<Record<string, string>> = {
  overview:
    'its movement window and table totals are kept for the present only (source_stats counts are not dated).',
  coverage: 'per-source counts and recipe state are current-state counters with no history.',
  theses:
    'claim readings are rewritten in place as trailing data is revised, and statuses are recomputed with the thesis definitions in today’s code. The judge’s verdicts are at /export/claim_verdicts.csv?as_of=.',
  alert:
    'an alert is never rewritten, so its row is the same at every moment after it was raised. Use /api/alerts?as_of= to see which alerts existed then.',
  identifiers:
    'it’s a registry kept in code, and each identifier is dated by its own fetched_at instead.',
  probes:
    'each day’s reading is dated and kept, and nothing here is rewritten later. Read the day you want from days.',
  capability:
    'Epoch refits the whole index when it adds benchmarks, and only its newest file is read. Each stored copy is in recipe_observations, dated the day it was read: /export/recipe_observations.csv.',
  'page-data':
    'it returns the live page’s own hydration payload. Ask the API route the page reads from with as_of instead.',
}

/** A 400 for a route that does not rebuild its payload as of T. Never ignore it. */
export function refuseAsOf(event: H3Event, name: string): void {
  if (getQuery(event)[AS_OF_PARAM] === undefined) return
  throw createError({
    statusCode: 400,
    message: asOfRefusal(
      event.path.split('?')[0]!,
      AS_OF_REFUSALS[name] ?? 'this response isn’t rebuilt from stored history yet.',
      '/export/<table> for every append-only table',
    ),
  })
}

interface ServeOptions<T> {
  /** Cuts the answer from the set; without it, the whole payload of that name. */
  read?: (set: PublishedSet) => Promise<T>
  /** The payload has versions (Publishable.asOf), so the route answers `as_of`. */
  asOf?: true
  /** The one entity the answer is about, when it is about one. */
  key?: string
}

/**
 * The answer every JSON route sends: the published payload of that name, or what `read` cuts
 * from the published set. With `asOf`, a request carrying `as_of` gets the same from the version
 * that stood then (answerAt); without, it is refused rather than handed today's payload.
 */
export function serveTerminal<T extends object | null>(
  event: H3Event,
  name: string,
  options: ServeOptions<T> & { read: (set: PublishedSet) => Promise<T> },
): Promise<T>
export function serveTerminal<K extends keyof PayloadTypes>(
  event: H3Event,
  name: K,
  options?: Pick<ServeOptions<PayloadTypes[K]>, 'asOf'>,
): Promise<PayloadTypes[K]>
export async function serveTerminal(
  event: H3Event,
  name: string,
  options: ServeOptions<object | null> = {},
): Promise<unknown> {
  const read = options.read ?? ((set: PublishedSet) => set.payload(name as keyof PayloadTypes))
  let at: string | undefined
  if (!options.asOf) refuseAsOf(event, name)
  else at = (await getValidatedQuery(event, parseAsOfQuery)).as_of
  setResponseHeader(event, 'Cache-Control', cacheControlFor(event, TERMINAL_CACHE_CONTROL))
  const timings: ServerTiming[] = []
  const payload = await timed(timings, 'published', async () =>
    at === undefined ? read(await publishedSet()) : answerAt(name, at, read, options.key),
  )
  setResponseHeader(event, 'Server-Timing', serverTimingHeader(timings))
  // A licensee's key carries the paid license on older data in place of CC
  // BY-NC (PAID_LICENSE). Nothing else in the payload changes with a key.
  if (!resolvedApiKey(event) || payload === null || typeof payload !== 'object') return payload
  return paidLicensed(payload)
}

/** The Drizzle client, for routes that stream rather than cache. */
export { db as terminalDb }
