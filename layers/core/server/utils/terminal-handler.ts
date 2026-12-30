// What every terminal API route does around its query: read the poll tick,
// build the query context, and serve the payload through the KV cache.
//
// Freshness differs by door: a JSON response may trail the newest stamp by up to
// five minutes at the edge (TERMINAL_CACHE_CONTROL), while the HTML cache
// (renderer/html-cache.ts) is keyed on the stamp and trails it by the five seconds
// an isolate keeps one (terminal-cache.ts › STAMP_KEEP_MS).
//
// A miss reaches D1 only through the compute gate (compute-gate.ts). While it or D1
// refuses, a live payload is the route's last good one, with its
// own older `as_of` (shared/utils/stale-payload.ts). So is one read in the
// seconds after the stamp moved, while this stamp's is computed behind the
// response (terminal-cache.ts › STAND_IN_WINDOW_MS). A point-in-time payload
// never is.

import { db } from '@nuxthub/db'
import type { H3Event } from 'nitro/h3'

import sourcesYaml from 'raw:~~/sources.yaml'

/** A minute fresh at the edge, then up to four more served stale while revalidating. The KV entry is keyed by the data stamp, so it never outlives the data. */
export const TERMINAL_CACHE_CONTROL = 'public, max-age=60, stale-while-revalidate=240'

/**
 * How a route answers `as_of`. 'none' refuses it (refuseAsOf); the others
 * rebuild the payload at the instant and differ only in which instants they
 * refuse: 'snapshot' one before the store's first snapshot, 'pricing' and
 * 'hiring' one before that axis's Internet Archive backfill
 * (archive-floor.ts), and 'filed' none, since filed facts are read by
 * filing date.
 */
export type AsOfMode = 'none' | 'snapshot' | 'pricing' | 'hiring' | 'filed'

function resolveVariant(name: string, variant: Variant, timings?: ServerTimings): Promise<string> {
  // A stamp read is shared per isolate under the payload's name
  // (sharedVariantStamp), and a D1 fault in it is a 503.
  return variantKey(variant, (read) =>
    timed(timings, 'variant', () => sharedVariantStamp(name, withDatabaseFault(read))),
  )
}
export type RebuiltAsOf = Exclude<AsOfMode, 'none'>

export interface PayloadOptions extends CacheOptions {
  /** Called with the payload's own `as_of` when it is the route's last good one, not this tick's. */
  onStale?: (asOf: string | null) => void
  /**
   * Never answer a miss with the previous payload: compute it in the request.
   * The cache warm's renders set it, since they are the recompute readers are
   * shielded from, and a warm that took stand-ins would store nothing.
   */
  freshOnly?: boolean
}

/**
 * The payload for `name` in the current tick, computed with `query` on a cache
 * miss. An empty database gets an honest empty shape, never a 500. An
 * unreachable one, or one that is busy (compute-gate.ts), answers with the last
 * payload a compute stored for the route (freshOrLastGood), logged as
 * `stale_payload_served` and spooled as an ops event at most once per isolate
 * per ten minutes. With none stored it
 * throws, which Nitro turns into a 503 and the error plugin spools as an ops
 * event.
 *
 * Just after the stamp moves, a caller with a `defer` is answered the same way
 * before D1 is asked (cachedTerminal › standIn), logged as
 * `previous_payload_served`. That is the cache working, so nothing is spooled.
 *
 * Takes no event so the MCP tools (layers/core/server/utils/mcp.ts) read the
 * same KV entries the JSON routes fill.
 */
export async function terminalPayload<T>(
  name: string,
  query: (context: QueryContext) => Promise<T>,
  // The cache key must include anything that changes the payload. A route
  // with input (alerts?limit=) passes it here.
  variant: Variant = '',
  options: PayloadOptions = {},
): Promise<T> {
  // A variant read is the route's own stamp, not its input, so every stamp of
  // the route shares one pointer and a failed read of it still finds the entry.
  const lastGood = lastGoodKey(pointerName(name, variantInput(variant)))
  const { freshOnly, ...cache } = options
  let stoodIn = false
  const { value, fault } = await freshOrLastGood(kv, lastGood, async () => {
    const [stamp, key] = await Promise.all([
      timed(options.timings, 'stamp', liveStamp),
      resolveVariant(name, variant, options.timings),
    ])
    const context = { ...queryContext(sourcesYaml, stamp.poll), sourceLookups }
    const entry = cacheName(name, key)
    const compute = (background: boolean) => (unneeded: () => boolean) =>
      withDatabaseFault(() =>
        gatedCompute(
          terminalCacheKey(entry, stamp.key),
          async () => markFailing(await query(context), await failingNow(stamp, context)),
          { background, defer: options.defer, unneeded },
        ),
      )()
    return cachedTerminal(kv, entry, stamp.key, compute(false), {
      ...cache,
      lastGood,
      standIn: freshOnly
        ? undefined
        : { compute: compute(true), onServed: () => void (stoodIn = true) },
    })
  })
  if (stoodIn) {
    const asOf = payloadAsOf(value)
    logEvent('info', 'previous_payload_served', { route: name, as_of: asOf })
    options.onStale?.(asOf)
  }
  if (fault !== undefined) {
    const asOf = payloadAsOf(value)
    logEvent('warn', 'stale_payload_served', {
      route: name,
      as_of: asOf,
      error: errorDetail(fault),
    })
    options.onStale?.(asOf)
    // To KV, not D1, which is refusing (ops-spool.ts).
    const report = staleReports.note(name, errorDetail(fault))
    if (report && options.defer) options.defer(report())
    else await report?.()
  }
  return served(value)
}

/** One copy per isolate, for every live payload that asks. A rebuild as of T reads its own. */
const sourceLookups = keptSourceLookups()

const staleReports = staleReporter((detail) =>
  spoolOpsEvent(kv, { kind: STALE_PAYLOAD_KIND, detail }),
)

let failing: { stamp: string | null; sources: Record<string, string> } | undefined

/** The failing sources for this tick, read once and shared by every payload computed in it. Runs inside a payload's own compute, so the gate already counts it. */
async function failingNow(
  stamp: TerminalStamps,
  context: QueryContext,
): Promise<Record<string, string>> {
  if (failing?.stamp === stamp.key) return failing.sources
  const sources = await cachedTerminal(kv, cacheName('failing-sources', ''), stamp.key, () =>
    failingSources(db, stamp.poll, retiredSourceIds(context.registry)),
  )
  failing = { stamp: stamp.key, sources }
  return sources
}

export interface AsOfOptions extends CacheOptions {
  /**
   * Spends the caller's budget for a build (api-access.ts › spendAsOfMiss), or throws the 429.
   * Called before the compute gate, and never on a quick cache hit. A KV read slower than
   * KV_HEDGE_MS spends one too, and its hit still wins over a refusal.
   */
  spendMiss: () => Promise<void>
}

/**
 * `terminalPayload` as of the instant `at` (a validated `as_of`): the query
 * runs with ctx.at set and the payload carries `point_in_time`. The entry is
 * keyed on `at` as well as the live stamp, so a historical payload and the live
 * one never share a key, and a poll still rotates both, so a late write about an
 * earlier instant (a judge alert) is picked up on the next tick.
 */
export async function terminalPayloadAt<T extends object | null>(
  name: string,
  at: string,
  query: (context: QueryContext) => Promise<T>,
  variant: Variant,
  asOf: RebuiltAsOf,
  { spendMiss, ...options }: AsOfOptions,
): Promise<AsOfPayload<T>> {
  const [stamp, key] = await Promise.all([
    timed(options.timings, 'stamp', liveStamp),
    resolveVariant(name, variant, options.timings),
  ])
  // eventTime rides beside the payload: on a hit the query does not run, so
  // ctx.notes is empty and the entry has to remember it.
  type Entry = { data: T & { point_in_time: PointInTimeMeta }; eventTime: boolean } | null
  const cached = cacheName(name, `${key}|${AS_OF_PARAM}=${at}`)
  const compute = async (): Promise<Entry> => {
    try {
      if (asOf === 'snapshot') await assertKnowable(db, at)
      else if (asOf !== 'filed') await assertArchiveKnowable(db, at, asOf)
    } catch (error) {
      if (error instanceof PointInTimeError) {
        throw createError({ statusCode: 400, message: error.message })
      }
      throw error
    }
    const context = queryContext(sourcesYaml, await pollStampAt(db, at), undefined, at)
    const data = await query(context)
    // null is "not known at T" (an unknown SKU), which the route turns into its 404.
    if (data === null) return null
    const point_in_time = pointInTimeMeta(at, context.notes)
    return { data: { ...data, point_in_time }, eventTime: context.notes.eventTime }
  }
  const entry = await cachedTerminal<Entry>(
    kv,
    cached,
    stamp.key,
    async (unneeded) => {
      await spendMiss()
      return withDatabaseFault(() =>
        gatedCompute(terminalCacheKey(cached, stamp.key), compute, {
          defer: options.defer,
          unneeded,
        }),
      )()
    },
    options,
  )
  if (entry === null) return null as AsOfPayload<T>
  const { data, eventTime } = entry
  const published = eventTime ? EVENT_TIME_PUBLISHED : at
  return served({
    ...data,
    point_in_time: {
      ...data.point_in_time,
      license: asOfLicense(at, undefined, undefined, published),
    },
  }) as AsOfPayload<T>
}

/**
 * The archive backfill and the filed facts both landed on the split day
 * (2026-11-04), so data an event-time answer reads was published here no
 * earlier than that, however old the instant it describes.
 */
const EVENT_TIME_PUBLISHED = LICENSE_SPLIT_EFFECTIVE

function liveStamp(): Promise<TerminalStamps> {
  return sharedTerminalStamp(withDatabaseFault(() => terminalStamps(db)))
}

// The build is part of the key: a deploy that changes what a query returns
// (its code, a thesis definition) must not be served the previous build's
// payload until the next poll.
function cacheName(name: string, variant: string): string {
  const build = useRuntimeConfig().public.buildSha || 'dev'
  return `${name}@${build}${variant ? `:${variant}` : ''}`
}

/**
 * What a route's last-good pointer is named: its cache name and input under the
 * payload epoch (nuxt.config.ts › payloadEpoch), not the build. An entry is
 * keyed on the build because a deploy may change what its query returns. A
 * pointer only has to promise that the payload it names has the shape this
 * build's pages read, and a build with the same epoch changed no file a query
 * can read. Keyed on the build it was empty after every deploy, docs-only ones
 * included, and a D1 fault in the next minutes answered 503. A deploy that does
 * change the server still starts with none: payloads have no schema to check an
 * older one against.
 */
function pointerName(name: string, input: string): string {
  const config = useRuntimeConfig()
  const epoch = config.payloadEpoch || config.public.buildSha || 'dev'
  return `${name}@${epoch}${input ? `:${input}` : ''}`
}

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

/**
 * A last good payload is kept by no cache, names its `as_of` in a header, and
 * tells the page render it is part of (shared/utils/stale-payload.ts). A
 * request from outside a render has no list to add to.
 */
function markStale(event: H3Event, asOf: string | null): void {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  setResponseHeader(event, STALE_PAYLOAD_HEADER, staleHeaderValue(asOf))
  const rendering = event.context[STALE_PAYLOADS_CONTEXT] as (string | null)[] | undefined
  rendering?.push(asOf)
}

/** What a payload read for `event` may do behind its response, and whom it tells about an older payload. Every terminalPayload call in a request handler passes them. */
export function requestOptions(event: H3Event): PayloadOptions {
  return {
    // The KV write on a miss runs after the response is sent.
    defer: (promise) => event.waitUntil(promise),
    onStale: (asOf) => markStale(event, asOf),
    freshOnly: getRequestHeader(event, WARM_RENDER_HEADER) !== undefined,
  }
}

interface ServeOptions {
  /** Anything besides the stamps that changes the payload. */
  variant?: Variant
  asOf?: AsOfMode
}

/**
 * `terminalPayload`, plus the edge Cache-Control every JSON route sends. With
 * `asOf` other than 'none' a request carrying `as_of` is rebuilt at that
 * instant (terminalPayloadAt); without, it is refused rather than handed
 * today's payload.
 */
export function serveTerminal<T>(
  event: H3Event,
  name: string,
  query: (context: QueryContext) => Promise<T>,
  options?: ServeOptions & { asOf?: 'none' },
): Promise<T>
export function serveTerminal<T extends object | null>(
  event: H3Event,
  name: string,
  query: (context: QueryContext) => Promise<T>,
  options: ServeOptions & { asOf: RebuiltAsOf },
): Promise<T | AsOfPayload<T>>
export async function serveTerminal(
  event: H3Event,
  name: string,
  query: (context: QueryContext) => Promise<object | null>,
  { variant = '', asOf = 'none' }: ServeOptions = {},
): Promise<unknown> {
  let at: string | undefined
  if (asOf === 'none') refuseAsOf(event, name)
  else at = (await getValidatedQuery(event, parseAsOfQuery)).as_of
  setResponseHeader(event, 'Cache-Control', cacheControlFor(event, TERMINAL_CACHE_CONTROL))
  const options = { ...requestOptions(event), timings: [] as ServerTiming[] }
  const payload =
    at === undefined || asOf === 'none'
      ? await terminalPayload(name, query, variant, options)
      : await terminalPayloadAt(name, at, query, variant, asOf, {
          ...options,
          spendMiss: () => spendAsOfMiss(event),
        })
  setResponseHeader(event, 'Server-Timing', serverTimingHeader(options.timings))
  // A licensee's key carries the paid license on older data in place of CC
  // BY-NC (PAID_LICENSE). Nothing else in the payload changes with a key.
  if (!resolvedApiKey(event) || payload === null || typeof payload !== 'object') return payload
  return paidLicensed(payload)
}

/** The Drizzle client, for routes that stream rather than cache. */
export { db as terminalDb }
