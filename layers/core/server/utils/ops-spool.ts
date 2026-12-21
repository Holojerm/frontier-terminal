// Ops events about D1 failing, kept in KV until D1 is well again.
//
// Reporting a D1 failure to `ops_events` sends D1 another write at the moment it is
// refusing them. On 2026-12-21 that insert was refused too, and its own failure was what
// alerted (#744). So these events go to KV, and ops:watch moves them into the table every
// half hour, dated when they happened.

import * as tables from '#server/db/schema'

const PREFIX = 'ops-spool:'

/** Outlives a D1 outage of a day; past that the fleet board has long said the app is down. */
const SPOOL_TTL_SECONDS = 86_400

/** The most events one drain moves, so an outage's backlog is not a burst of its own. */
export const SPOOL_DRAIN_MAX = 100

/** The slice of unstorage's Storage the spool uses, so tests can pass a Map-backed fake. */
export interface SpoolStore {
  setItem(key: string, value: OpsSpoolEntry, opts?: { ttl?: number }): Promise<unknown>
  getItem(key: string): Promise<unknown>
  getKeys(prefix: string): Promise<string[]>
  removeItem(key: string): Promise<unknown>
}

interface OpsSpoolEntry extends OpsEventInput {
  at: string
}

/** Keeps `input` for the next drain. Never rejects: it runs inside error handling. */
export async function spoolOpsEvent(
  store: Pick<SpoolStore, 'setItem'>,
  input: OpsEventInput,
  now: Date = new Date(),
): Promise<void> {
  const at = now.toISOString()
  try {
    await store.setItem(
      `${PREFIX}${at.replaceAll(':', '-')}:${crypto.randomUUID()}`,
      { ...input, at },
      { ttl: SPOOL_TTL_SECONDS },
    )
  } catch (error) {
    logEvent('warn', 'ops_spool_write_failed', { kind: input.kind, error: String(error) })
  }
}

/** Moves the spooled events into `ops_events`, oldest first. An event is removed only once its row is in. */
export async function drainOpsSpool(store: SpoolStore, db: OpsDb): Promise<number> {
  const keys = (await store.getKeys(PREFIX)).toSorted().slice(0, SPOOL_DRAIN_MAX)
  let moved = 0
  for (const key of keys) {
    const entry = (await store.getItem(key)) as OpsSpoolEntry | null
    if (entry) {
      await db.insert(tables.opsEvents).values({
        kind: entry.kind,
        detail: entry.detail?.slice(0, 500) ?? null,
        path: entry.path ?? null,
        createdAt: new Date(entry.at),
      })
      moved++
    }
    await store.removeItem(key)
  }
  return moved
}

/** One event per path and isolate in this long: every route of a page fails in the same second. */
export const FAULT_REPORT_INTERVAL_MS = 60_000

/** Lets the first D1 fault on a path through in each window, and says how many were held back since. */
export function faultThrottle(now: () => number = Date.now) {
  const paths = new Map<string, { at: number; held: number }>()
  return (path: string): { held: number } | null => {
    const last = paths.get(path)
    if (last && now() - last.at < FAULT_REPORT_INTERVAL_MS) {
      last.held++
      return null
    }
    // Alert and SKU paths are open-ended.
    if (paths.size >= 200) paths.clear()
    paths.set(path, { at: now(), held: 0 })
    return { held: last?.held ?? 0 }
  }
}
