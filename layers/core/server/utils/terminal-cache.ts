// A KV cache for the terminal payloads, keyed by the poll tick. The TTL is
// garbage collection only (TERMINAL_CACHE_TTL_SECONDS); freshness comes from the key.
//
// The key carries the newest source_runs.started_at and the newest write of every
// writer outside the poll (terminalStamps), so a poll or a judge run invalidates
// every cached payload by construction: nothing is evicted, and a reader never
// gets a payload older than the tick the page says it reflects.
//
// Fails open: on a KV error the payload is recomputed from D1 and the miss is
// logged. Takes the store explicitly so layers/core/test/terminal-cache.test.ts
// drives it with a Map.

import { sql } from 'drizzle-orm'

import { contentHashOfText } from './contracts/keys'
import { isDatabaseFault } from './d1-fault'
import type { PipelineDb } from './pipeline-store'
import { timed, type ServerTimings } from './server-timing'

/** The slice of unstorage's Storage the cache uses, so tests can pass a Map-backed fake. */
export interface CacheStore {
  get(key: string): Promise<unknown>
  set(key: string, value: unknown, opts?: { ttl?: number }): Promise<unknown>
}

/**
 * The key carries the poll stamp, so the next poll orphans every entry whatever
 * its TTL. The TTL is a garbage-collection deadline, not a staleness bound:
 * shortening it only throws away correct entries and makes a reader recompute
 * from D1. The payloads share one stamp and expire together, so an early expiry
 * makes one reader recompute all of them.
 *
 * It is also how old a fallback may be (freshOrLastGood): an orphaned entry is
 * what a route answers with while D1 refuses reads. 90 minutes keeps the entries
 * computed after one hourly survey until the next survey has finished writing,
 * which is when D1 has been overloaded.
 */
export const TERMINAL_CACHE_TTL_SECONDS = 5400

export interface TerminalStamps {
  /** The newest poll tick (max source_runs.started_at), or null before the first one: every payload's `as_of`. */
  poll: string | null
  /** What the KV and HTML caches key on: the poll tick and every later writer. Null before anything was written. */
  key: string | null
}

/**
 * The poll tick plus the newest write of each writer that changes a served
 * payload outside the poll: the judge (its alerts, the last of its runs that
 * changed anything, since one that only looked would orphan every payload for
 * nothing, then the class-map decisions and the claim and track-record verdicts, which land after
 * its row and so are keyed on their own), other alert writers (the hiring
 * rollup, exposure ingest), the thesis evaluation (it runs after the survey's
 * recipes), the track-record searches and the candidates they and the GDELT
 * backfill find, and the filed-fact reads. One statement, each subquery a max()
 * on an indexed column. A route's own variant adds only what this can't see:
 * its input, or a stamp from a table outside this list.
 */
export async function terminalStamps(db: PipelineDb): Promise<TerminalStamps> {
  const [row] = await db.all<Record<string, string | null>>(
    sql`select
      (select max(started_at) from source_runs) as poll,
      (select max(changed_at) from judge_runs) as judge,
      (select max(created_at) from alerts) as alerts,
      (select max(decided_at) from class_map_decisions) as classes,
      (select max(computed_at) from claim_readings) as readings,
      (select max(judged_at) from claim_verdicts) as verdicts,
      (select max(judged_at) from track_record_verdicts) as ratings,
      (select max(found_at) from track_record_candidates) as candidates,
      (select max(searched_at) from track_record_searches) as searches,
      (select max(started_at) from filed_fact_reads) as filed`,
  )
  const poll = row?.poll ?? null
  const writes = WRITERS.map((w) => row?.[w] ?? null)
  if (poll === null && writes.every((w) => w === null)) return { poll, key: null }
  return { poll, key: [poll ?? 'never-polled', ...writes.map((w) => w ?? '-')].join('+') }
}

const WRITERS = [
  'judge',
  'alerts',
  'classes',
  'readings',
  'verdicts',
  'ratings',
  'candidates',
  'searches',
  'filed',
] as const

/** The stamp reads in flight, by key. Module scope, so they are shared per isolate, not per request. */
const inFlight = new Map<string, { promise: Promise<unknown>; startedAt: number }>()

/** The last value each stamp read returned in this isolate, and when that read began. */
const lastRead = new Map<string, { value: unknown; at: number }>()

/**
 * How long an isolate goes on using a stamp it has read.
 *
 * Every payload lookup needs the poll stamp and most need the route's own, so a lab page
 * that finds all its payloads in KV still read 25 to 38 stamps from D1, and a burst of
 * pages read thousands. A payload may already be a minute old at the edge
 * (TERMINAL_CACHE_CONTROL), so a stamp five seconds old changes nothing a reader sees,
 * and it holds an isolate to one read of each stamp per five seconds. A stamp that lags
 * is safe: a payload is stored under the older key it was asked for, never the reverse.
 */
export const STAMP_KEEP_MS = 5_000

/** How long the last stamp still serves when D1 will not give a new one: its payloads are in KV. */
export const STAMP_GRACE_MS = 60_000

/** Reads every stamp again on the next request. The cache warm calls it: it runs in the isolate whose poll just moved them. */
export function forgetStamps(): void {
  lastRead.clear()
}

/**
 * `read`, at most once per STAMP_KEEP_MS for one `key`, and once for all the callers
 * waiting on it. A rejection is shared too (one 503, not eight) unless the last value is
 * young enough to stand for it, and the cleared slot lets the next request try again.
 */
async function sharedRead<T>(
  key: string,
  read: () => Promise<T>,
  waitMs: number,
  now: () => number,
): Promise<T> {
  // One key is always one read function, so a kept value and a joined slot are a T.
  const kept = lastRead.get(key) as { value: T; at: number } | undefined
  if (kept && now() - kept.at < STAMP_KEEP_MS) return kept.value
  const spare = kept && now() - kept.at < STAMP_GRACE_MS ? kept : undefined

  const slot = inFlight.get(key)
  if (slot && now() - slot.startedAt < waitMs) {
    const joined = await joinRead(slot.promise as Promise<T>, waitMs - (now() - slot.startedAt))
    if (joined.settled) return joined.value
    if (spare) return spare.value
    // The read this one waited on is lost. Whoever comes back first starts another, and
    // the rest wait on that: each reading for itself would be the burst again.
    if (inFlight.get(key) === slot) inFlight.delete(key)
    return sharedRead(key, read, waitMs, now)
  }

  const startedAt = now()
  const tracked = read()
    .then(
      (value) => {
        lastRead.set(key, { value, at: startedAt })
        return value
      },
      (error: unknown) => {
        if (spare && isDatabaseFault(error)) return spare.value
        throw error
      },
    )
    .finally(() => {
      if (inFlight.get(key)?.promise === tracked) inFlight.delete(key)
    })
  inFlight.set(key, { promise: tracked, startedAt })
  return tracked
}

/** `terminalStamps`, read once for every caller in the isolate for STAMP_KEEP_MS. */
export function sharedTerminalStamp<T>(
  read: () => Promise<T>,
  waitMs = STAMP_SHARE_WAIT_MS,
  now: () => number = Date.now,
): Promise<T> {
  return sharedRead('terminal', read, waitMs, now)
}

/**
 * A route's own variant stamp (recipeRunsStamp, probesStamp, …), shared the same
 * way under the route's payload `name`.
 *
 * A cold lab page and its tear sheet call about 19 routes, and every lab's page
 * calls the same ones with a different `?lab=`. Unshared, a crawler opening the
 * nine labs at once sent each variant read nine times over in one second, some
 * of them count(*) scans, and D1 answered "overloaded" to every query in flight
 * (#744, 2026-12-08 04:19Z).
 */
export function sharedVariantStamp(
  name: string,
  read: () => Promise<string>,
  waitMs = STAMP_SHARE_WAIT_MS,
  now: () => number = Date.now,
): Promise<string> {
  return sharedRead(`variant:${name}`, read, waitMs, now)
}

/**
 * How long a caller waits on another caller's stamp read before giving up on it.
 *
 * The slot is per isolate, so concurrent requests share it. Workers ties a D1
 * read to the request that started it: if that request is cancelled (a reader
 * closes the tab) the read never settles, and a promise from an ended request
 * context is dropped rather than resolved in another (the
 * handle_cross_request_promise_resolution flag). Unbounded, every later page
 * request in the isolate would join that dead promise and hang with no bytes
 * sent. A healthy stamp read takes 10–90ms, so a second's wait costs nothing
 * normally, and an abandoned slot is replaced after it.
 */
export const STAMP_SHARE_WAIT_MS = 1000

/**
 * Workers' rejection for a promise owned by an ended request. Joiners see this
 * instead of a hang when the owner was cancelled. It once turned one cancelled
 * read under D1 load into 133 503s across every route in a second.
 */
const ENDED_REQUEST = /request that has since ended/

/** The shared read if it lands within `budgetMs`. The timer lives in the caller's context, so it always fires. */
async function joinRead<T>(
  shared: Promise<T>,
  budgetMs: number,
): Promise<{ settled: true; value: T } | { settled: false }> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<{ settled: false }>((resolve) => {
    timer = setTimeout(() => resolve({ settled: false }), Math.max(0, budgetMs))
  })
  try {
    return await Promise.race([
      shared.then(
        (value) => ({ settled: true as const, value }),
        (error: unknown) => {
          if (!(error instanceof Error && ENDED_REQUEST.test(error.message))) throw error
          return { settled: false as const }
        },
      ),
      late,
    ])
  } finally {
    clearTimeout(timer)
  }
}

/** Workers KV refuses a longer key with a 414, on read and on write. */
export const KV_KEY_MAX_BYTES = 512

/**
 * A route whose variant joins several stamps (credit-raises joins seven) plus
 * the poll stamp's ten parts ran past KV_KEY_MAX_BYTES, so its every read and
 * write failed and each visitor and warm recomputed it (639 bytes, from
 * 2026-12-09). Such a key is hashed, keeping its route name readable.
 */
export function terminalCacheKey(name: string, stamp: string | null): string {
  const key = `terminal:${name}:${stamp ?? 'never-polled'}`
  if (new TextEncoder().encode(key).byteLength <= KV_KEY_MAX_BYTES) return key
  const route = name.split('@')[0]!.slice(0, 64)
  return `terminal:${route}#${contentHashOfText(key)}`
}

/**
 * How long a KV read may take before the recompute starts alongside it.
 *
 * A key this colo read recently answers in 3–20ms. A cold key (the normal case
 * here: the cache:warm cron writes from one data center and readers arrive in
 * others) took 0.5–2.6s in production whatever the value's size, while the
 * recompute takes 10–700ms. Past this budget the read is almost certainly cold,
 * so the reader gets whichever of the two finishes first.
 */
export const KV_HEDGE_MS = 100

export interface CacheOptions {
  /** Collects Server-Timing stages for the caller's response. */
  timings?: ServerTimings
  /**
   * The request's waitUntil. Given one, the write on a miss runs after the
   * response is sent, since a KV put costs 200–350ms in production.
   */
  defer?: (promise: Promise<unknown>) => void
  /** Overrides KV_HEDGE_MS; tests use it to make the race deterministic. */
  hedgeMs?: number
  /**
   * A lastGoodKey. Given one, a stored compute records its entry's key there
   * for freshOrLastGood. Point-in-time entries pass none.
   */
  lastGood?: string
  /** The clock, for the stand-in window and the pointer's age. Tests pass their own. */
  now?: () => number
}

/**
 * A payload, computed here or handed over by the request that did (compute-gate-client.ts),
 * which stored it. `unneeded` turns true once a slow KV read has answered instead.
 */
type Compute<T> = (unneeded: () => boolean) => Promise<T | ComputedElsewhere<T>>

/**
 * Lets the route's previous payload answer a miss while this one is computed
 * behind the response. Needs `lastGood` and `defer`; without either the miss is
 * computed in the request, as before.
 */
export interface StandIn<T> {
  /**
   * The compute to run after the response. It may throw an error carrying
   * `skipped: true` to decline (no slot free): nothing is stored, and the next
   * request tries again.
   */
  compute: Compute<T>
  /** Called when the answer is the previous payload, not this stamp's. */
  onServed: () => void
}

/**
 * How long after an isolate first sees a stamp the previous payload may stand
 * in for a missing one.
 *
 * A poll moves the stamp and orphans every entry at once, and for the next
 * seconds every reader's request was a recompute: on 2026-12-09 at 20:09:43Z
 * poll:fast moved it while one client walked the lab pages and a crawler read
 * alert permalinks, and nine seconds later D1 refused every query in flight.
 * Inside the window those readers get the payload the route served a moment
 * ago, with its own `as_of`, and each missing entry is computed once behind the
 * response (compute-gate.ts). The cache warm fills the pages readers open in
 * the same seconds. After it a miss is computed in the request again, so a
 * route nobody read during the window never keeps serving its last payload.
 */
export const STAND_IN_WINDOW_MS = 90_000

/**
 * The oldest payload that may stand in, by when it was stored. Twenty minutes
 * spans one fast tick (every 15), so the entry a reader was served before the
 * tick is still usable after it, and anything older is recomputed instead.
 * A D1 fault's fallback (freshOrLastGood) is not held to it.
 */
export const STAND_IN_MAX_AGE_MS = 20 * 60_000

/** When this isolate first saw each recent stamp. A few, because a request that read the stamp before a poll can finish after one that read it later. */
const stampFirstSeen = new Map<string, number>()
const STAMPS_REMEMBERED = 8

/** How long ago this isolate first saw `stamp`: 0 on its first sight. */
export function stampAgeMs(stamp: string | null, now: number): number {
  const key = stamp ?? 'never-polled'
  const seen = stampFirstSeen.get(key)
  if (seen !== undefined) return now - seen
  if (stampFirstSeen.size >= STAMPS_REMEMBERED) {
    stampFirstSeen.delete(stampFirstSeen.keys().next().value!)
  }
  stampFirstSeen.set(key, now)
  return 0
}

/** A compute behind a response that never finished (its request was cancelled) frees its entry after this. */
export const REVALIDATE_LEASE_MS = 30_000
const REVALIDATING_MAX = 500

/** The entries being computed behind a response in this isolate, by key, with when each began. */
const revalidating = new Map<string, number>()

/** Whether this caller is the one to compute `key` behind its response: one per isolate at a time. */
function claimRevalidation(key: string, now: number): boolean {
  const began = revalidating.get(key)
  if (began !== undefined && now - began < REVALIDATE_LEASE_MS) return false
  // Bounded: alert and SKU variants are open-ended, and an isolate can live for hours.
  if (revalidating.size >= REVALIDATING_MAX) revalidating.clear()
  revalidating.set(key, now)
  return true
}

type Read<T> = { found: true; value: T } | { found: false }

/**
 * Serve `name` for the tick `stamp` from the store, computing and storing it on
 * a miss. `compute` runs at most once per (name, stamp) per TTL normally, and
 * every time under a failing store (slower, still correct). A slow read is
 * hedged (KV_HEDGE_MS).
 *
 * With `standIn`, a miss inside STAND_IN_WINDOW_MS is answered with the route's
 * previous payload when one recent enough is stored, and this stamp's is
 * computed after the response, once (compute-gate.ts). A slow read is then raced
 * against that payload, not against a recompute: in the window after a poll a
 * recompute per cold data center is the load D1 refused.
 */
export async function cachedTerminal<T>(
  store: CacheStore,
  name: string,
  stamp: string | null,
  computeOrTake: Compute<T>,
  {
    timings,
    defer,
    hedgeMs = KV_HEDGE_MS,
    lastGood,
    now = Date.now,
    standIn,
  }: CacheOptions & { standIn?: StandIn<T> } = {},
): Promise<T> {
  const key = terminalCacheKey(name, stamp)
  const startedAt = Date.now()
  const stampAge = stampAgeMs(stamp, now())
  const read: Promise<Read<T>> = store.get(key).then(
    (hit) =>
      hit !== null && hit !== undefined ? { found: true, value: hit as T } : { found: false },
    (error: unknown) => {
      console.warn(
        JSON.stringify({ kind: 'terminal_cache_unavailable', name, error: String(error) }),
      )
      return { found: false }
    },
  )
  const mark = (desc: string) => timings?.push({ name: 'kv', dur: Date.now() - startedAt, desc })

  let stored = false
  let found = false
  const taking = async (from: Compute<T>): Promise<T> => {
    const payload = await from(() => found)
    if (!(payload instanceof ComputedElsewhere)) return payload
    stored = true
    return payload.value
  }
  const compute = () => taking(computeOrTake)

  const write = async (value: T) => {
    if (stored) return
    try {
      await store.set(key, value, { ttl: TERMINAL_CACHE_TTL_SECONDS })
      // After the entry, so the pointer never names one that was not stored.
      if (lastGood) {
        await store.set(lastGood, { key, at: now() }, { ttl: TERMINAL_CACHE_TTL_SECONDS })
      }
    } catch (error) {
      console.warn(
        JSON.stringify({ kind: 'terminal_cache_write_failed', name, error: String(error) }),
      )
    }
  }
  const persist = async (value: T) => {
    if (defer) defer(write(value))
    else await timed(timings, 'kv-put', () => write(value))
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  const slow = new Promise<'slow'>((resolve) => {
    timer = setTimeout(() => resolve('slow'), hedgeMs)
  })
  const first = await Promise.race([read, slow])
  clearTimeout(timer)

  if (first !== 'slow' && first.found) {
    mark('hit')
    return first.value
  }

  if (standIn && lastGood && defer && stampAge < STAND_IN_WINDOW_MS) {
    const previous = readLastGood<T>(store, lastGood, {
      not: key,
      storedSince: now() - STAND_IN_MAX_AGE_MS,
    })
    // The first of the two to be found, or null once both have missed. Neither
    // read rejects (a store error is a miss), so nothing here can either.
    type Answer = { from: 'fresh' | 'previous'; value: T }
    const answer = await new Promise<Answer | null>((resolve) => {
      let misses = 0
      const settle = (from: Answer['from']) => (r: Read<T>) => {
        if (r.found) resolve({ from, value: r.value })
        else if (++misses === 2) resolve(null)
      }
      void read.then(settle('fresh'))
      void previous.then(settle('previous'))
    })
    if (answer?.from === 'fresh') {
      mark('slow-hit')
      return answer.value
    }
    if (answer) {
      mark('stand-in')
      defer(
        (async () => {
          // A read still in flight when the previous payload answered may yet be a hit.
          if ((await read).found || !claimRevalidation(key, now())) return
          try {
            await write(await taking(standIn.compute))
          } catch (error) {
            if ((error as { skipped?: unknown } | null)?.skipped !== true) {
              console.warn(
                JSON.stringify({ kind: 'terminal_revalidate_failed', name, error: String(error) }),
              )
            }
          } finally {
            revalidating.delete(key)
          }
        })(),
      )
      standIn.onServed()
      return answer.value
    }
    // Neither is stored: the read has settled as a miss, so compute in the request.
    mark('miss')
    const value = await timed(timings, 'compute', compute)
    await persist(value)
    return value
  }

  if (first !== 'slow') {
    mark('miss')
    const value = await timed(timings, 'compute', compute)
    await persist(value)
    return value
  }

  // Cold read: race it against the recompute, first success wins. A failed
  // recompute still loses to a hit, and the loser is left to finish. The value
  // is written only if the read turns out to be a miss.
  void read.then((r) => void (found = r.found))
  const computed = timed(timings, 'compute', compute)
  const fromRead = read.then((r) =>
    r.found
      ? { value: r.value, via: 'slow-hit' }
      : computed.then((value) => ({ value, via: 'slow' })),
  )
  const fromCompute = computed.then((value) => ({ value, via: 'slow' }))
  let winner: { value: T; via: string }
  try {
    winner = await Promise.any([fromRead, fromCompute])
  } catch (error) {
    throw error instanceof AggregateError ? error.errors[0] : error
  }
  mark(winner.via)
  const settle = read.then(async (r) => {
    if (!r.found) await write(winner.value)
  })
  // Without a waitUntil there is nothing to hold the request open for the
  // write, and waiting would hand the reader the slow read back.
  if (defer) defer(settle)
  else void settle
  return winner.value
}

/** A read of a route's own stamp: the newest write of tables terminalStamps does not see. */
export type StampRead = () => Promise<string>

/**
 * What changes a payload besides the stamps: the route's input (a string), a
 * read of its own stamp, or both. The two are kept apart because the input
 * names which payload this is, while the stamp only says how new it is: the
 * entry is keyed on both, the last-good pointer on the input alone.
 */
export type Variant = string | StampRead | { input: string; stamp: StampRead }

/** The input half of a variant, which a route's last-good pointer is keyed on. */
export function variantInput(variant: Variant): string {
  if (typeof variant === 'string') return variant
  return typeof variant === 'function' ? '' : variant.input
}

/**
 * What a variant adds to an entry's key: its input, its stamp as `read` returns
 * it, or `<stamp>:<input>`. A stamp with no input keys on the stamp alone, so a
 * route's unfiltered entry is the one its MCP tool reads.
 */
export async function variantKey(
  variant: Variant,
  read: (stamp: StampRead) => Promise<string>,
): Promise<string> {
  if (typeof variant === 'string') return variant
  if (typeof variant === 'function') return read(variant)
  const stamp = await read(variant.stamp)
  return variant.input ? `${stamp}:${variant.input}` : stamp
}

/**
 * Where the key of a payload's newest stored entry is kept. `name` is the
 * route's cache name with its input and without any stamp, so the pointer
 * outlives the stamp that orphaned the entry it names.
 *
 * One small KV write beside each payload write, and no more often: the payload
 * writes were most of the namespace's 13,000 to 21,000 writes a day
 * (2026-12-02 to 12-09), so the pointers at most double them. Two isolates
 * computing one payload in the same second already wrote one key twice, and
 * KV's refusal of the second write (one a second per key) is caught the same
 * way.
 *
 * The fixed last segment keeps one pointer's key from being the start of
 * another's (`ground-truth@b` and `ground-truth@b:anthropic`). KV does not
 * mind, but the dev store is files, where a key cannot be both a file and a
 * folder, and the second write failed there.
 */
export function lastGoodKey(name: string): string {
  return `terminal-last-good:${name}:@`
}

/**
 * The entry `lastGood` names, if the pointer and the entry are both still
 * stored. `standIn` narrows it to an entry that may answer a miss: another key
 * than the one that missed, stored since the given instant (a pointer written
 * before stand-ins carries no time and never qualifies).
 */
async function readLastGood<T>(
  store: CacheStore,
  lastGood: string,
  standIn?: { not: string; storedSince: number },
): Promise<Read<T>> {
  try {
    const pointer = (await store.get(lastGood)) as
      | { key?: unknown; at?: unknown }
      | null
      | undefined
    if (typeof pointer?.key !== 'string') return { found: false }
    if (standIn) {
      if (pointer.key === standIn.not) return { found: false }
      if (typeof pointer.at !== 'number' || pointer.at < standIn.storedSince)
        return { found: false }
    }
    const value = await store.get(pointer.key)
    return value !== null && value !== undefined
      ? { found: true, value: value as T }
      : { found: false }
  } catch (error) {
    console.warn(
      JSON.stringify({ kind: 'terminal_cache_unavailable', name: lastGood, error: String(error) }),
    )
    return { found: false }
  }
}

/**
 * `fresh`, or when it fails on a D1 fault, the last payload a compute stored
 * under `lastGood`, with the fault beside it. D1 refused reads for a few
 * seconds during a poll on 2026-12-09, right after the poll had orphaned every
 * entry, and 13 of the front page's 19 requests answered 503.
 *
 * The fallback is handed back as it was stored, so it carries its own older
 * `as_of`, and nothing is written: the new stamp's key stays empty for the next
 * request to compute. Any other failure (our code, a 4xx) is thrown unchanged,
 * and so is the fault when no entry is left to serve.
 */
export async function freshOrLastGood<T>(
  store: CacheStore,
  lastGood: string,
  fresh: () => Promise<T>,
): Promise<{ value: T; fault?: unknown }> {
  try {
    return { value: await fresh() }
  } catch (error) {
    if (!isDatabaseFault(error)) throw error
    const read = await readLastGood<T>(store, lastGood)
    if (!read.found) throw error
    return { value: read.value, fault: error }
  }
}
