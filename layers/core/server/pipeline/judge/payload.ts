import { JUDGE_CONTEXT, JUDGE_REVIEWS } from '#server/registries/judge'
import { JUDGE_CHANGE_LIMIT, pendingChanges } from './pending'
import type { JudgeContextEntry } from './review'

// What the judge is handed: the pending changes, the cursor to send back, and
// every registry block (server/registries/judge.ts): JUDGE_CONTEXT's, then each
// JUDGE_REVIEWS offer, each documented in its own module. GET
// /api/judge/pending serves it to the routine; the judge:run task reads it
// directly (api-run.ts).

/** The context blocks, then every review's offer, in registry order. */
export const JUDGE_BLOCKS: readonly JudgeContextEntry[] = [
  ...JUDGE_CONTEXT,
  ...JUDGE_REVIEWS.flatMap((r) => (r.offer ? [r.offer] : [])),
]

/** Which review keys the offers travel under, for the "anything to review?" check. */
export const JUDGE_OFFER_KEYS: ReadonlySet<string> = new Set(
  JUDGE_REVIEWS.flatMap((r) => (r.offer ? [r.offer.key] : [])),
)

export interface JudgePending {
  changes: ChangeRow[]
  total_pending: number
  since: string | null
  /** The judged_through to send back: the newest detected_at among `changes`. */
  through: string | null
  limit: number
  /** Each JUDGE_BLOCKS entry's reading, under its key. */
  blocks: Record<string, unknown>
}

export async function readJudgePending(
  db: PipelineDb,
  readRaw: RawReader,
  sourcesYaml: string,
  now: Date,
): Promise<JudgePending> {
  const { changes, total_pending, since, through } = await pendingChanges(db, JUDGE_CHANGE_LIMIT)
  const ctx = { db, readRaw, changes, sourcesYaml, now }
  const read = await Promise.all(JUDGE_BLOCKS.map((b) => b.read(ctx)))
  return {
    changes,
    total_pending,
    since,
    through,
    limit: JUDGE_CHANGE_LIMIT,
    blocks: Object.fromEntries(JUDGE_BLOCKS.map((b, i) => [b.key, read[i]])),
  }
}
