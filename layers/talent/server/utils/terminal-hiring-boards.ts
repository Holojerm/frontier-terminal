// Which of a lab's job boards answers at an instant, read from the store: a board that
// replaced another (HIRING_SOURCES › earlier) takes over at its first read, so the
// rows of the board it replaced count until then and never after. Read by the hiring
// views, their history and the hiring floor, so none of them counts one lab's roles
// twice or reads a board change as closures and openings. A board's first read is its
// first snapshot (source_stats), where its series starts (series_from) and where the
// lab's live record does (archive-floor.ts).

import { inArray } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import type { LabId } from '#layers/core/shared/types/common'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import type { QueryContext } from '#layers/core/server/utils/terminal-db'
import {
  hiringBoardAt,
  labelOf,
  PROVIDER_DISPLAY,
  PROVIDER_ORDER,
  switchedHiringPrimaries,
  type HiringBoardAt,
} from '#layers/core/server/utils/terminal-sources'

/** Each switched board's first read: its first snapshot's fetch. */
export async function hiringFirstReads(db: PipelineDb): Promise<Map<string, string>> {
  const primaries = switchedHiringPrimaries()
  if (primaries.length === 0) return new Map()
  const rows = await db
    .select({ source_id: tables.sourceStats.source_id, at: tables.sourceStats.first_fetched_at })
    .from(tables.sourceStats)
    .where(inArray(tables.sourceStats.source_id, primaries))
  return new Map(rows.flatMap((r) => (r.at ? [[r.source_id, r.at] as const] : [])))
}

/** Each fed lab's board in force at `at` (null: now), given hiringFirstReads' map. */
export function hiringBoardsAt(
  firstReads: ReadonlyMap<string, string>,
  at: string | null,
): Map<LabId, HiringBoardAt> {
  const out = new Map<LabId, HiringBoardAt>()
  for (const lab of PROVIDER_ORDER) {
    const board = hiringBoardAt(lab, (primary) => {
      const t = firstReads.get(primary)
      return t !== undefined && (at === null || t <= at) ? t : null
    })
    if (board) out.set(lab, board)
  }
  return out
}

/** The source ids whose job rows do not count: every board not in force. */
export const excludedJobSources = (boards: ReadonlyMap<LabId, HiringBoardAt>): Set<string> =>
  new Set([...boards.values()].flatMap((b) => b.excluded))

/** Says, on a point-in-time read, which board answered for a lab that changed boards. */
export function noteHiringBoards(
  ctx: QueryContext,
  boards: ReadonlyMap<LabId, HiringBoardAt>,
): void {
  if (ctx.at === null) return
  for (const [lab, board] of boards) {
    if (!board.replaced) continue
    const [now] = board.source_ids
    const [before] = board.replaced.source_ids
    ctx.notes.method.add(
      `${PROVIDER_DISPLAY[lab]} roles are read from ${now} (${labelOf(now!).label}) since its first read at ${board.replaced.at}, and from ${before} before then. A board change, not hiring: the old board's last roles are left out from then on rather than counted as closures, the new board's are not counted as openings, and the daily series starts again there.`,
    )
  }
}
