// The model-release timeline: every model a vendor page started listing after
// that page's baseline that no other page or archived price list had listed
// first (terminal-history.ts › releaseEvents).

import { and, eq, min, sql } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import { releaseEvents } from './terminal-history'

export async function queryReleases(db: PipelineDb, ctx: QueryContext): Promise<ReleasesData> {
  const [added, baseline, [earliest], archived] = await Promise.all([
    db
      .select()
      .from(tables.changes)
      .where(and(eq(tables.changes.entity_type, 'model'), eq(tables.changes.change_type, 'added'))),
    loadBaselineInstants(db),
    db.select({ at: min(tables.snapshots.fetched_at) }).from(tables.snapshots),
    archivedModels(db),
  ])
  const log_from = earliest?.at ?? null
  const { rows, excluded_baseline } = releaseEvents(
    added,
    baseline,
    (url) => sourceIdForUrl(url, ctx),
    preTrackingModels(archived, log_from),
  )
  return { ...stampOf(ctx), rows, excluded_baseline, log_from }
}

/** Each model an archived copy of a lab's pricing page listed, with its first capture. */
function archivedModels(db: PipelineDb) {
  return db
    .select({
      provider: tables.archivedPrices.provider,
      slug: sql<string | null>`json_extract(${tables.archivedPrices.payload}, '$.model_slug')`,
      first: min(tables.archivedPrices.captured_at),
    })
    .from(tables.archivedPrices)
    .groupBy(
      tables.archivedPrices.provider,
      sql`json_extract(${tables.archivedPrices.payload}, '$.model_slug')`,
    )
}

/** Canonical ids of the archived models captured before the live log starts: out before we looked. */
export function preTrackingModels(
  rows: readonly { provider: string; slug: string | null; first: string | null }[],
  logFrom: string | null,
): Set<string> {
  const out = new Set<string>()
  for (const r of rows) {
    if (!r.slug || !r.first) continue
    if (logFrom !== null && Date.parse(r.first) >= Date.parse(logFrom)) continue
    out.add(canonicalModelId(r.provider, r.slug))
  }
  return out
}
