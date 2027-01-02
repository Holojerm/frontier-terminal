// When the store's own record of an axis begins, and whether the Internet
// Archive backfill reaches further back: which past days have a version to answer
// `as_of` from (payload-versions.ts), and what each is built from.
// The archived rows themselves are read in layers/pricing/server/utils/terminal-price-archive.ts
// (price lists) and layers/talent/server/utils/terminal-hiring-archive.ts (job boards).

import { and, eq, sql } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import type { LabId } from '../../shared/types/common'
import type { PipelineDb } from './pipeline-store'
import {
  HIRING_SOURCES,
  PROVIDER_ORDER,
  hiringBoards,
  type SourceRegistry,
} from './terminal-sources'
import { firstSnapshotAt } from './terminal-asof'

/** The earliest instant the backfill looks at. */
export const ARCHIVE_FROM = '2023-01-01T00:00:00.000Z'

/** archive_captures.id is `<era>:<timestamp>`; a point's source_id names the era. */
export const archiveSourceId = (captureId: string) => `wayback:${captureId.split(':')[0]}`

/** The axes the Internet Archive backfill covers. */
export type ArchiveAxis = 'pricing' | 'hiring'

/** Whether `at` is before every lab's live floor, so the whole answer comes from the archive. */
export async function beforeLiveFloor(db: PipelineDb, at: string): Promise<boolean> {
  const first = await firstSnapshotAt(db)
  return first === null || at < first
}

/** Captures of `axis` that were read and stored. */
export const parsedOn = (axis: ArchiveAxis) =>
  and(eq(tables.archiveCaptures.status, 'parsed'), eq(tables.archiveCaptures.axis, axis))

/** Every day a capture of `axis` was taken: when an answer from the archive moves. */
export async function captureDays(db: PipelineDb, axis: ArchiveAxis): Promise<string[]> {
  const day = sql<string>`substr(${tables.archiveCaptures.captured_at}, 1, 10)`
  const rows = await db.selectDistinct({ day }).from(tables.archiveCaptures).where(parsedOn(axis))
  return rows.map((r) => r.day)
}

/**
 * Where each lab's live record begins: the first fetch of its own pricing
 * pages ('pricing'), or of its first job board ('hiring': a lab that changed
 * boards was read live from the first one on). Labs joined at
 * different times, so one floor for all of them dropped a later lab between
 * the archive's end and its own first fetch. A lab never fetched has no entry;
 * a lab with no board is left out of 'hiring' (labsBeforeFloor never names it).
 */
export async function labLiveFloors(
  db: PipelineDb,
  registry: SourceRegistry,
  axis: ArchiveAxis,
): Promise<Map<LabId, string>> {
  const live = await db
    .select({
      source_id: tables.sourceStats.source_id,
      first: tables.sourceStats.first_fetched_at,
    })
    .from(tables.sourceStats)
  const firstOf = new Map(live.flatMap((l) => (l.first ? [[l.source_id, l.first] as const] : [])))
  const out = new Map<LabId, string>()
  for (const lab of PROVIDER_ORDER) {
    const first = floorSources(registry, axis, lab)
      .map((id) => firstOf.get(id))
      .filter((at): at is string => at !== undefined)
      .sort()[0]
    if (first) out.set(lab, first)
  }
  return out
}

function floorSources(registry: SourceRegistry, axis: ArchiveAxis, lab: LabId): string[] {
  if (axis === 'hiring') return hiringBoards(lab).map((b) => b[0]!)
  return registry.sources
    .filter((s) => s.axis === 'pricing-catalog' && s.provider === lab)
    .map((s) => s.source_id)
}

/** The labs whose live record had not begun at `at`, whose answer comes from the archive. */
export function labsBeforeFloor(
  floors: ReadonlyMap<LabId, string>,
  at: string,
  axis: ArchiveAxis,
): LabId[] {
  return PROVIDER_ORDER.filter((lab) => {
    if (axis === 'hiring' && !('source_ids' in HIRING_SOURCES[lab])) return false
    const floor = floors.get(lab)
    return floor === undefined || at < floor
  })
}
