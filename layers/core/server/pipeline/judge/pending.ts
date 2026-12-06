import { and, count, eq, gte, isNotNull, notInArray, sql } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import { ChangeRow } from '../../utils/contracts'
import type { PipelineDb } from '../../utils/pipeline-store'
import { DAY_MS } from '#layers/core/shared/utils/dates'

// What readJudgePending hands the judge: change rows detected since
// the last judged run, minus the ones that only say "the board re-stamped
// its timestamps" and the tripwire hits on filers nobody here tracks, oldest
// first and capped.
//
// Nothing is deleted by either filter. The rows stay in `changes`, in the
// export and on every public endpoint; they just do not wake the judge.

/**
 * Cap on what one judge run considers, oldest first: the cursor moves to the
 * newest change offered, so a newest-first cap skipped everything it left out.
 * The route reports total_pending so the cap never bites silently.
 */
export const JUDGE_CHANGE_LIMIT = 200

/**
 * Normalized-payload fields a job board rewrites without changing the
 * posting. The names are the parser output's (layers/talent/server/pipeline/parsers/hiring):
 * Ashby's `publishedAt` lands as `published_at`, and Greenhouse's
 * `first_published` / `updated_at` as `published_at` / `updated_at`.
 */
const JOB_TIMESTAMP_FIELDS = ['published_at', 'updated_at'] as const

/**
 * Per entity type, the payload fields a source re-stamps without the entry
 * changing. A disclosure index prints a "Report updated" date that moves on
 * any revision; the row keeps it (the earliest one is the publication date),
 * but a change there alone is not news. Model and filing rows carry no such
 * field.
 */
const TIMESTAMP_FIELDS: Readonly<Record<string, readonly string[]>> = {
  job: JOB_TIMESTAMP_FIELDS,
  disclosure: ['listed_on'],
}

/**
 * Entity types the judge never sees. 'ranking' rows are a daily time series
 * (~50 rows a day), not events; demand share is read off /api/rankings. The
 * signal band's counts exclude the same set
 * (layers/alerts/server/utils/terminal-alerts.ts).
 */
// 'filed_fact', 'guidance', 'guidance_check', 'gpu_price' and the observation rules'
// types exist only as citations of rule-based alerts already written
// (layers/companies/server/exposure/alerts.ts, guidance-alerts.ts,
// layers/compute/server/pipeline/gpu-median-floor.ts, layers/core/server/pipeline/observation-alerts.ts).
export const JUDGE_EXCLUDED_ENTITY_TYPES = [
  'ranking',
  // A deadline's status is the missed-deadline floor's (filing-floors.ts); the
  // filing that settles it reaches the judge as a 'filing'.
  'report_deadline',
  'filed_fact',
  'guidance',
  'guidance_check',
  'gpu_price',
  'adoption_series',
  'data_center',
  'rate_limit',
  'capability',
  'token_claim',
  'pay_band',
  'deal_score',
  'revenue_score',
  'supplier_passage',
] as const

/** The WHERE fragment that keeps excluded entity types out of a changes query. */
export const judgeEligible = () =>
  notInArray(tables.changes.entity_type, [...JUDGE_EXCLUDED_ENTITY_TYPES])

/** A `modified` whose before/after differ only in its type's TIMESTAMP_FIELDS.
 * Typed on plain strings so a raw D1 row qualifies without a parse. */
export function isTimestampOnlyChange(change: {
  entity_type: string
  change_type: string
  before_json: string | null
  after_json: string | null
}): boolean {
  const fields = TIMESTAMP_FIELDS[change.entity_type]
  if (!fields || change.change_type !== 'modified') return false
  if (change.before_json === null || change.after_json === null) return false
  const strip = (json: string) => {
    const value = JSON.parse(json) as Record<string, unknown>
    for (const field of fields) delete value[field]
    return value
  }
  return stableEquals(strip(change.before_json), strip(change.after_json))
}

/**
 * A `filing` change about a company this terminal does not track. The EDGAR
 * full-text tripwires sweep every filer for "Anthropic" and "OpenAI"
 * (sources.yaml: "Open keyword sweeps across all filers are confirmed noisy
 * (micro-cap false positives) — whitelist only."). Those hits are stored and
 * diffed, but the judge wrote headlines tying them to a lab through the search
 * query alone, which grounding rejected; s1-floor already alerts on
 * whitelisted rows only.
 *
 * `whitelist_cik` is safe to filter on: submissions and company-facts feeds are
 * derived only for whitelisted or resolved CIKs. A lab's own first S-1 arrives
 * before it is whitelisted and is filtered here, but the cik-resolved rule
 * (layers/companies/server/pipeline/filing-floors.ts) alerts on it at `critical`.
 */
export function isUntrackedFilingChange(change: {
  entity_type: string
  before_json: string | null
  after_json: string | null
}): boolean {
  if (change.entity_type !== 'filing') return false
  // A removal carries its row in before_json; everything else in after_json.
  const json = change.after_json ?? change.before_json
  if (json === null) return false
  const row = JSON.parse(json) as { whitelist_cik?: unknown }
  return row.whitelist_cik === null || row.whitelist_cik === undefined
}

function stableEquals(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const ak = Object.keys(a).sort()
  const bk = Object.keys(b).sort()
  if (ak.length !== bk.length || ak.some((k, i) => k !== bk[i])) return false
  return ak.every((k) =>
    stableEquals((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
  )
}

/** The window of the capacity-strain rule's "three or more incidents". */
const INCIDENT_WINDOW_HOURS = 24

/**
 * The `incidents` block of readJudgePending: added incidents per provider
 * over a fixed window, so the rule does not depend on how the polls happened
 * to fall into judge batches. Empty when no incident is pending.
 */
export async function incidentCounts(
  db: PipelineDb,
  pending: readonly ChangeRow[],
  now = new Date(),
) {
  const window_hours = INCIDENT_WINDOW_HOURS
  if (!pending.some((c) => c.entity_type === 'incident' && c.change_type === 'added')) {
    return { window_hours, providers: [] }
  }
  const since = new Date(now.getTime() - window_hours * 3_600_000).toISOString()
  const providers = await db
    .select({ provider: tables.changes.provider, added: count() })
    .from(tables.changes)
    .where(
      and(
        eq(tables.changes.entity_type, 'incident'),
        eq(tables.changes.change_type, 'added'),
        gte(tables.changes.detected_at, since),
      ),
    )
    .groupBy(tables.changes.provider)
    .orderBy(tables.changes.provider)
  return { window_hours, providers }
}

/** The newest judged_through across judge_runs, or null before the first run. */
export async function judgedThrough(db: PipelineDb): Promise<string | null> {
  // Ordered by instant, not by string: a cursor written without milliseconds
  // ("…:00Z") sorts after a later one written with them ("…:00.500Z").
  const [row] = await db
    .select({ at: tables.judgeRuns.judged_through })
    .from(tables.judgeRuns)
    .where(isNotNull(tables.judgeRuns.judged_through))
    .orderBy(sql`julianday(${tables.judgeRuns.judged_through}) desc`)
    .limit(1)
  return row?.at ?? null
}

/**
 * The WHERE fragment for "detected after the cursor", compared as instants.
 * The string bound a day early keeps the detected_at index in play (it holds
 * for any offset a timestamp may carry); julianday() is the exact test, since
 * a string comparison misorders "…:00Z" against "…:00.500Z".
 */
export function detectedAfter(since: string | null) {
  if (since === null) return undefined
  const floor = new Date(Date.parse(since) - DAY_MS).toISOString().slice(0, 10)
  return and(
    gte(tables.changes.detected_at, floor),
    sql`julianday(${tables.changes.detected_at}) > julianday(${since})`,
  )
}

/**
 * How many of `times` (detected_at instants, oldest first) one run is
 * offered: up to `limit`, cut back to an instant boundary. The judge
 * advances the cursor to the newest offered instant, so a cut inside one
 * would strand that instant's other rows behind the cursor for good. One
 * instant holding more than `limit` rows (a new source's first poll) is
 * offered whole rather than not at all.
 */
export function offerCount(times: readonly number[], limit: number): number {
  if (times.length <= limit) return times.length
  let n = limit
  while (n > 0 && times[n] === times[n - 1]) n--
  if (n > 0) return n
  n = limit
  while (n < times.length && times[n] === times[n - 1]) n++
  return n
}

interface PendingChanges {
  changes: ChangeRow[]
  /** Pending after both filters, before the cap. */
  total_pending: number
  /** The cursor the selection started from; null on the first run. */
  since: string | null
  /** The newest detected_at offered: the judged_through this run should send. Null when nothing is. */
  through: string | null
}

export async function pendingChanges(
  db: PipelineDb,
  limit: number = JUDGE_CHANGE_LIMIT,
): Promise<PendingChanges> {
  const since = await judgedThrough(db)
  const rows = await db
    .select()
    .from(tables.changes)
    .where(and(judgeEligible(), detectedAfter(since)))
  const pending = rows
    .filter((row) => !isTimestampOnlyChange(row) && !isUntrackedFilingChange(row))
    .map((row) => ({ row, at: Date.parse(row.detected_at) }))
    .sort((a, b) => a.at - b.at || (a.row.id < b.row.id ? -1 : a.row.id > b.row.id ? 1 : 0))
  const offered = pending.slice(
    0,
    offerCount(
      pending.map((p) => p.at),
      limit,
    ),
  )
  return {
    changes: offered.map((p) => ChangeRow.parse(p.row)),
    total_pending: pending.length,
    since,
    through: offered.at(-1)?.row.detected_at ?? null,
  }
}
