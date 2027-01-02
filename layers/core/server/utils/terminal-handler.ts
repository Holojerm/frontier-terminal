// What every terminal API route does around its answer: read the published set
// (published-read.ts), refuse or rebuild `as_of`, and set the headers.
//
// A point-in-time payload is still computed from D1, through the KV cache and the compute
// gate (compute-gate.ts). Nothing else here reads D1.

import { db } from '@nuxthub/db'
import type { H3Event } from 'nitro/h3'

import sourcesYaml from 'raw:~~/sources.yaml'

import type { PayloadTypes } from '#server/registries/payloads'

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

export interface AsOfRead<T> {
  /** Which instants the route refuses (AsOfMode). */
  mode: RebuiltAsOf
  query: (context: QueryContext) => Promise<T>
  /** Anything besides the instant that changes the payload. */
  variant?: string
}

/**
 * The answer every JSON route sends: the published payload of that name, or what `read` cuts
 * from the published set. With `asOf`, a request carrying `as_of` is rebuilt at that instant
 * (terminalPayloadAt); without, it is refused rather than handed today's payload.
 */
export function serveTerminal<T extends object | null>(
  event: H3Event,
  name: string,
  options: { read: (set: PublishedSet) => Promise<T>; asOf?: AsOfRead<T> },
): Promise<T>
export function serveTerminal<K extends keyof PayloadTypes>(
  event: H3Event,
  name: K,
  options?: { asOf?: AsOfRead<PayloadTypes[K]> },
): Promise<PayloadTypes[K]>
export async function serveTerminal(
  event: H3Event,
  name: string,
  options: {
    read?: (set: PublishedSet) => Promise<object | null>
    asOf?: AsOfRead<object | null>
  } = {},
): Promise<unknown> {
  const { asOf } = options
  const read = options.read ?? ((set: PublishedSet) => set.payload(name as keyof PayloadTypes))
  let at: string | undefined
  if (!asOf) refuseAsOf(event, name)
  else at = (await getValidatedQuery(event, parseAsOfQuery)).as_of
  setResponseHeader(event, 'Cache-Control', cacheControlFor(event, TERMINAL_CACHE_CONTROL))
  const timings: ServerTiming[] = []
  const payload =
    at === undefined || !asOf
      ? await timed(timings, 'published', async () => read(await publishedSet()))
      : await terminalPayloadAt(name, at, asOf.query, asOf.variant ?? '', asOf.mode, {
          timings,
          defer: (promise) => event.waitUntil(promise),
          spendMiss: () => spendAsOfMiss(event),
        })
  setResponseHeader(event, 'Server-Timing', serverTimingHeader(timings))
  // A licensee's key carries the paid license on older data in place of CC
  // BY-NC (PAID_LICENSE). Nothing else in the payload changes with a key.
  if (!resolvedApiKey(event) || payload === null || typeof payload !== 'object') return payload
  return paidLicensed(payload)
}

/** The Drizzle client, for routes that stream rather than cache. */
export { db as terminalDb }
