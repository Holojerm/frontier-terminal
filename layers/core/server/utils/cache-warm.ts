// Keeps the KV payload cache warm, so a reader never pays for a recompute. The
// payload keys carry the build and the poll stamp (terminal-handler.ts ›
// cacheName, terminal-cache.ts › terminalCacheKey), so every deploy and every
// poll that writes a source_runs row orphans them, and the next reader's page
// would recompute a dozen routes from D1 (up to ~700ms for /api/theses). The
// cron renders, in-process and right after the key moves, the enumerable pages
// a reader opened in the last hour, plus the front page; one marker per (build,
// stamp) keeps a quiet tick to one D1 and one KV read. /prices/<sku> pages are
// not enumerated, and the HTML edge cache, being per data centre, is warmed
// only in the cron's own.
//
// Why only those pages: nearly every poll moves the stamp, about 150 times a
// day, while readers open about 5,400 pages a day across 15+ data centres. A
// warm of every page took ~10s of CPU and was about half the Worker's CPU,
// most of it on pages nobody opened before the next tick orphaned them
// (2026-12-07). A page off the list renders on its next visit, which records
// it, so the warm follows what readers open.

/** Garbage collection only, like the payload TTL: a new stamp or build makes a new marker. */
export const WARM_MARKER_TTL_SECONDS = 2400

/** How long a reader's visit keeps a page on the warm list. */
export const WARM_DEMAND_TTL_SECONDS = 3600

/** An isolate re-records a page at most this often, so a busy page costs a few KV writes an hour, not one per view. */
export const WARM_DEMAND_RECORD_EVERY_MS = 10 * 60_000

export const WARM_DEMAND_SEEN_MAX = 500

export const WARM_DEMAND_PREFIX = 'cache-warm-demand:'

/** Encoded, since the KV layer reads `/` and `:` in a key as separators. */
export function warmDemandKey(path: string): string {
  return `${WARM_DEMAND_PREFIX}${encodeURIComponent(path)}`
}

/** The paths behind the demand keys a KV listing returned. */
export function demandFromKeys(keys: readonly string[]): string[] {
  return keys.flatMap((key) => {
    const at = key.lastIndexOf(WARM_DEMAND_PREFIX)
    if (at === -1) return []
    try {
      return [decodeURIComponent(key.slice(at + WARM_DEMAND_PREFIX.length))]
    } catch {
      return []
    }
  })
}

/** Warmed whatever the demand: an eighth of all page views. */
export const ALWAYS_WARM: readonly string[] = ['/']

/**
 * The enumerable paths a reader opened recently, plus ALWAYS_WARM, in the
 * order given. Taken from `paths`, never from `demanded`, so a scraper opening
 * made-up URLs cannot grow the warm past today's page list.
 */
export function demandedPaths(paths: readonly string[], demanded: Iterable<string>): string[] {
  const wanted = new Set([...ALWAYS_WARM, ...demanded])
  return paths.filter((p) => wanted.has(p))
}

/**
 * Records that a reader opened `path`, at most once per WARM_DEMAND_RECORD_EVERY_MS
 * per isolate. `seen` is the isolate's memory of what it last recorded. Only a
 * reader counts: the warm's own renders carry no client IP and are skipped by
 * the caller, so the list cannot keep itself alive.
 */
export function shouldRecordDemand(
  seen: Map<string, number>,
  path: string,
  nowMs: number,
): boolean {
  const last = seen.get(path)
  if (last !== undefined && nowMs - last < WARM_DEMAND_RECORD_EVERY_MS) return false
  // Bounded: alert and filing pages are open-ended, and an isolate can live for hours.
  if (seen.size >= WARM_DEMAND_SEEN_MAX) seen.clear()
  seen.set(path, nowMs)
  return true
}

/** Few enough at once that the cron never competes with readers for D1. */
export const WARM_CONCURRENCY = 3

export function warmMarkerKey(build: string, stamp: string | null): string {
  return `cache-warm:${build}:${stamp ?? 'never-polled'}`
}

/**
 * Claims a (build, stamp) warm across isolates. The five-minute tick's
 * cache:warm and each poll's warm can land in different isolates, which
 * runTask's de-duplication cannot see across; unclaimed, they rendered every
 * page at once and D1 refused reads ("too many resources consumed within a 10
 * second window"). Not released: the marker answers success, and after a
 * failure the claim lapses before the next tick. KV's TTL floor is 60s.
 */
export const WARM_LEASE_TTL_SECONDS = 120

export function warmLeaseKey(build: string, stamp: string | null): string {
  return `cache-warm-lease:${build}:${stamp ?? 'never-polled'}`
}

/**
 * The status the warm counts a render as. A page that rendered around a failed
 * data request answers 200 with DEGRADED_HEADER, and the HTML cache did not keep
 * it, so to the warm it is a 503: the marker stays unwritten and the next tick
 * renders the page again.
 */
export function warmedStatus(res: {
  status: number
  headers: { has(name: string): boolean }
}): number {
  return res.status === 200 && res.headers.has(DEGRADED_HEADER) ? 503 : res.status
}

export interface WarmDeps {
  store: CacheStore
  build: string
  stamp: () => Promise<string | null>
  /** Renders one path in-process and resolves to its status (warmedStatus). */
  render: (path: string) => Promise<number>
  /**
   * True while a poll holds the poll lock. Every row it writes moves the stamp,
   * so a warm started mid-poll renders every page for a stamp that is gone by
   * the time it finishes. The poll asks for its own warm once the lock is free.
   * Asked again before each page, so a warm that began first stops for the poll.
   */
  pollRunning?: () => Promise<boolean>
  /**
   * True on a tick that also starts a poll, before that poll holds the lock
   * (it took 35s to on 2026-12-15). Both at once ran the Worker out of memory
   * whenever a judge run or a deploy had moved the key since the last warm.
   */
  pollDue?: boolean
}

export type WarmResult =
  | { status: 'already-warm'; stamp: string | null }
  | { status: 'skipped'; reason: 'poll-due' | 'poll-running' | 'leased'; stamp: string | null }
  | { status: 'warmed'; stamp: string | null; pages: number; failed: string[] }

/** Passes per run when polls keep moving the stamp; the next tick picks up the rest. */
export const WARM_MAX_PASSES = 3

/**
 * Render `paths` once per (build, stamp). The marker is written only when
 * every page answered 200, so a failure retries next tick. A poll can land
 * mid-warm, and a poll's warm request joins the running one (Nitro's runTask),
 * so each pass re-reads the stamp and goes again if it moved. A function for
 * `paths` is called only once a pass has claimed the stamp, so a quiet tick
 * never lists the demand keys.
 */
export async function warmCaches(
  deps: WarmDeps,
  paths: readonly string[] | (() => Promise<readonly string[]>),
): Promise<WarmResult> {
  const list = typeof paths === 'function' ? paths : async () => paths
  let result = await warmOnce(deps, list)
  for (let pass = 1; pass < WARM_MAX_PASSES; pass++) {
    if (result.status !== 'warmed' || (await deps.stamp()) === result.stamp) break
    result = await warmOnce(deps, list)
  }
  return result
}

async function warmOnce(
  deps: WarmDeps,
  list: () => Promise<readonly string[]>,
): Promise<WarmResult> {
  const stamp = await deps.stamp()
  const marker = warmMarkerKey(deps.build, stamp)
  if (await deps.store.get(marker)) return { status: 'already-warm', stamp }
  if (deps.pollDue) return { status: 'skipped', reason: 'poll-due', stamp }
  if (await deps.pollRunning?.()) return { status: 'skipped', reason: 'poll-running', stamp }
  const lease = warmLeaseKey(deps.build, stamp)
  if (await deps.store.get(lease)) return { status: 'skipped', reason: 'leased', stamp }
  await deps.store.set(lease, true, { ttl: WARM_LEASE_TTL_SECONDS })

  const paths = await list()
  const failed: string[] = []
  const queue = [...paths]
  let pollStarted = false
  const worker = async () => {
    for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
      try {
        if (pollStarted || (await deps.pollRunning?.())) {
          pollStarted = true
          return
        }
        if ((await deps.render(path)) !== 200) failed.push(path)
      } catch {
        failed.push(path)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(WARM_CONCURRENCY, queue.length) }, worker))

  if (pollStarted) return { status: 'skipped', reason: 'poll-running', stamp }
  if (failed.length === 0) {
    await deps.store.set(marker, true, { ttl: WARM_MARKER_TTL_SECONDS })
  }
  return { status: 'warmed', stamp, pages: paths.length, failed }
}

/** Every page a reader can reach without a query or a SKU, deduplicated. */
export function warmPaths(pages: readonly { path: string }[]): string[] {
  return [...new Set(pages.map((p) => p.path))].filter((p) => p.startsWith('/') && !p.includes('?'))
}
