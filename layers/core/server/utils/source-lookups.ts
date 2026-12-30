// The per-source lookups a payload shares with every other one computed between two
// writes to the store.
//
// Both walk every source, so they answer the same for every SKU key. Read once per key, a crawl of the price permalinks spent 63% of D1's time on them and D1
// refused every reader for a few seconds (#1170, 2026-12-30 00:10Z). The compute gate
// cannot see it: it stops one key being computed twice, not two keys asking the same thing.
//
// Keyed on what source_stats counts, not on the poll stamp. A tick's sources share one
// started_at and land over the following minute, so the stamp stops moving at the first of
// them, and a copy kept from then would date the other sources to the previous poll until
// the next: enough for delistedBy() to strike a live SKU through.

import { sql } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import type { PipelineDb } from './pipeline-store'
import { firstSnapshotPerSource, sourceReads } from './terminal-db'

/** Shared between requests, so nothing may write to it. */
export interface SourceLookups {
  /** Newest successful read per source (sourceReads › reads). */
  reads: ReadonlyMap<string, string>
  /** First snapshot per source. */
  firsts: readonly { source_url: string; fetched_at: string }[]
}

export type ReadSourceLookups = (db: PipelineDb) => Promise<SourceLookups>

/** Both lookups straight from D1, the reads as of `at` or now. */
export async function readSourceLookups(
  db: PipelineDb,
  at: string | null = null,
): Promise<SourceLookups> {
  const [{ reads }, firsts] = await Promise.all([sourceReads(db, at), firstSnapshotPerSource(db)])
  return { reads, firsts }
}

/** Moves with every snapshot and run: insertRows() writes both counts in the row's own batch. */
async function sourceVersion(db: PipelineDb): Promise<string> {
  const [row] = await db
    .select({
      runs: sql<number>`coalesce(sum(${tables.sourceStats.run_count}), 0)`,
      snapshots: sql<number>`coalesce(sum(${tables.sourceStats.snapshot_count}), 0)`,
    })
    .from(tables.sourceStats)
  return `${row?.runs ?? 0}:${row?.snapshots ?? 0}`
}

/**
 * `readSourceLookups`, kept until a source is fetched or polled again. Each call still asks
 * D1 for the version, a sum over one row per source.
 *
 * Only a finished read is kept, never the promise: Workers drops a read whose request was
 * cancelled, and whoever had joined it would hang (terminal-cache.ts › STAMP_SHARE_WAIT_MS).
 * So computes that miss together each read, at most COMPUTE_SLOTS of them.
 */
export function keptSourceLookups(
  read: ReadSourceLookups = (db) => readSourceLookups(db),
): ReadSourceLookups {
  let kept: { version: string; lookups: SourceLookups } | undefined
  return async (db) => {
    // Before the lookups, so a write between the two leaves them newer than their version.
    const version = await sourceVersion(db)
    if (kept?.version === version) return kept.lookups
    const lookups = await read(db)
    kept = { version, lookups }
    return lookups
  }
}
