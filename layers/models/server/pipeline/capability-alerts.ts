// The capability rule: when Epoch AI's newest Capabilities Index file lists a model its file
// before did not, and that model scores above every other closed-weight (or every other
// open-weight) model in the same file, one alert cites it. No model in the loop.
//
// Epoch refits the index when it adds benchmarks, so scores of models already listed move
// between files and can reorder the top. That is a refit, not an event, and never alerts: only a
// model name the earlier file lacked can. A new name with the release date and organization of
// a name that left in the same step is a rename and is skipped, as is a model Epoch adds more
// than BACKFILL_DAYS after its release (a backfill, not a launch) and an unreleased one.
//
// The newest file is read against the one before, and only when it is under FRESH_DAYS old, so a
// first run over stored history alerts on nothing. Ids hash (model, file date): each fires once.

import { eq } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { writeFindings, type Finding } from '#layers/core/server/pipeline/observation-alerts'
import type { Provider } from '#layers/core/server/utils/contracts'
import { EPOCH_ECI, eciLab } from '../recipes/epoch-eci'

export const CAPABILITY_RULE = 'capability-floor' as const

const FRESH_DAYS = 7
export const BACKFILL_DAYS = 60
const DAY_MS = 86_400_000

type Row = typeof tables.recipeObservations.$inferSelect

export interface ScoredModel {
  model: string
  organization: string
  released: string
  eci: number
  ci_low: number | null
  ci_high: number | null
  group: string
  accessibility: string
  source_url: string
  fetched_at: string
}

const readModel = (r: Row): ScoredModel => {
  const p = JSON.parse(r.payload) as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  const bound = (v: unknown) => (typeof v === 'number' ? v : null)
  return {
    model: r.key,
    organization: str(p.organization),
    released: str(p.released),
    eci: r.value!,
    ci_low: bound(p.ci_low),
    ci_high: bound(p.ci_high),
    group: str(p.group),
    accessibility: str(p.accessibility),
    source_url: r.source_url,
    fetched_at: r.fetched_at,
  }
}

const GROUPS = { 'Closed weights': 'closed-weight', 'Open weights': 'open-weight' } as const
type Group = keyof typeof GROUPS
const isRanked = (m: ScoredModel): m is ScoredModel & { group: Group } =>
  m.group in GROUPS && m.accessibility !== 'Unreleased'

export interface FrontierMove {
  model: ScoredModel & { group: Group }
  /** The best other model of the same group in the same file. */
  rival: ScoredModel | null
  /** The best closed-weight model in the same file, for an open-weight move. */
  closed: ScoredModel | null
}

/** Pure: the new models in `later` that top their group, against the file `earlier`. */
export function frontierMoves(
  earlier: readonly ScoredModel[],
  later: readonly ScoredModel[],
  laterDate: string,
): FrontierMove[] {
  const was = new Set(earlier.map((m) => m.model))
  const is = new Set(later.map((m) => m.model))
  const gone = earlier.filter((m) => !is.has(m.model))
  const cutoff = Date.parse(`${laterDate}T00:00:00Z`) - BACKFILL_DAYS * DAY_MS
  const best = (pool: readonly ScoredModel[]) =>
    pool.reduce<ScoredModel | null>((a, b) => (!a || b.eci > a.eci ? b : a), null)
  const out: FrontierMove[] = []
  for (const m of later) {
    if (was.has(m.model) || !isRanked(m)) continue
    if (Date.parse(`${m.released}T00:00:00Z`) < cutoff) continue
    if (gone.some((g) => g.released === m.released && g.organization === m.organization)) continue
    const rival = best(later.filter((o) => o !== m && isRanked(o) && o.group === m.group))
    if (rival && m.eci <= rival.eci) continue
    const closed =
      m.group === 'Open weights'
        ? best(later.filter((o) => isRanked(o) && o.group === 'Closed weights'))
        : null
    out.push({ model: m, rival, closed })
  }
  return out
}

const score = (n: number) => grouped(n, 1)
const interval = (m: ScoredModel) =>
  m.ci_low !== null && m.ci_high !== null ? ` (${score(m.ci_low)} to ${score(m.ci_high)})` : ''

const CAVEAT =
  'Epoch AI’s Capabilities Index (CC BY 4.0) is fitted from benchmark scores: it measures capability on benchmarks, not use, cost or quality in production.'

/** One finding for a move, from the file dates it sits between. */
export function frontierFinding(
  move: FrontierMove,
  dates: { earlier: string; later: string },
): Finding {
  const m = move.model
  const lab = eciLab(m.organization)
  const provider: Provider = lab ?? 'other'
  const who = lab ? labName(lab) : m.organization || 'An unattributed developer'
  const kind = GROUPS[m.group]
  const versus = move.rival
    ? `above ${move.rival.model} at ${score(move.rival.eci)}, the best other ${kind} model in the same file`
    : `the first ${kind} model in the file`
  const closedLine =
    move.closed && m.group === 'Open weights'
      ? ` The best closed-weight model in the same file, ${move.closed.model}, scores ${score(move.closed.eci)}.`
      : ''
  return {
    rule: CAPABILITY_RULE,
    entity_type: 'capability',
    entity_key: `capability:${m.model}`,
    provider,
    period: dates.later,
    change_type: 'added',
    before: null,
    after: {
      model: m.model,
      summary: `${m.model} · ECI ${score(m.eci)} · ${dates.later}`,
      as_of: dates.later,
      eci: m.eci,
      ci_low: m.ci_low,
      ci_high: m.ci_high,
      released: m.released,
      organization: m.organization,
      weights: kind,
      previous_best: move.rival?.model ?? null,
      previous_best_eci: move.rival?.eci ?? null,
    },
    headline: `${who}’s ${m.model} tops Epoch AI’s index of ${kind} models at ${score(m.eci)}`,
    explanation: [
      `Epoch AI’s Capabilities Index of ${dates.later} scores ${m.model} (${m.organization || 'no organization given'}, released ${m.released}) at ${score(m.eci)}${interval(m)}, ${versus}. Its file of ${dates.earlier} did not list it.${closedLine}`,
      CAVEAT,
      `Rule-based: a released model the earlier file didn’t list that scores above every other ${kind} model in the same file. Refits of listed models, renames and models added more than ${BACKFILL_DAYS} days after release don’t count. No model in the loop.`,
    ].join(' '),
    source_url: m.source_url,
    fetched_at: m.fetched_at,
  }
}

/** Pure: the findings between the newest file and the one before it, if the newest is fresh. */
export function capabilityFindings(rows: readonly Row[], now: Date): Finding[] {
  const dated = rows.filter((r) => r.value !== null)
  const dates = [...new Set(dated.map((r) => r.date))].sort()
  const later = dates.at(-1)
  const earlier = dates.at(-2)
  if (!later || !earlier) return []
  if (now.getTime() - Date.parse(`${later}T00:00:00Z`) > FRESH_DAYS * DAY_MS) return []
  const at = (d: string) => dated.filter((r) => r.date === d).map(readModel)
  return frontierMoves(at(earlier), at(later), later).map((m) =>
    frontierFinding(m, { earlier, later }),
  )
}

export async function writeCapabilityAlerts(
  db: PipelineDb,
  now = new Date(),
): Promise<{ written: number; findings: number }> {
  const rows = await db
    .select()
    .from(tables.recipeObservations)
    .where(eq(tables.recipeObservations.recipe_id, EPOCH_ECI.id))
  const findings = capabilityFindings(rows, now)
  return { written: await writeFindings(db, findings, now), findings: findings.length }
}
