// The thesis layer's status writer: after each survey tick (and each judge run,
// for the judged claims), store every measured claim's readings and append a
// status-change row for any claim whose status moved. Readings are upserted (a
// recomputed day with revised inputs is rewritten; an identical one is left
// alone, computed_at included); status changes are append-only.

import { desc, inArray, sql } from 'drizzle-orm'

import type { ClaimDef, ClaimStatus, ThesisDef } from '../../shared/utils/thesis-types'
import type { CompanyId } from '#layers/core/shared/utils/companies'
import type { HiringHistoryData } from '../../../talent/shared/types/hiring'

import * as tables from '#server/db/schema'
import { contentHash } from '#layers/core/server/utils/contracts'
import { judgedThrough } from '#layers/core/server/pipeline/judge/pending'
import {
  chunk,
  D1_MAX_BOUND_PARAMS,
  type PipelineDb,
} from '#layers/core/server/utils/pipeline-store'
import { hiringHistoryFor } from './compute-signals'
import { evaluateJudgedClaim, type StoredVerdict } from './judged-status'
import { THESES } from './registry'
import { presentation, readSignal, recomputable, valueFormatOf, type SignalDeps } from './signals'
import {
  evaluateClaim,
  historyDays,
  indexDays,
  rebaseToHigh,
  staleGuard,
  type ClaimEvaluation,
  type MeasuredClaim,
  type StoredReading,
} from './status'

const READING_COLUMNS = 8

interface ClaimRun {
  claim_id: string
  readings_written: number
  status: ClaimStatus
  changed: boolean
}

type Reading = StoredReading & typeof tables.claimReadings.$inferSelect

/** What D1 holds on a set of claims, by claim id: enough to evaluate and show each. */
export interface ClaimStore {
  /** The stored readings each claim's rule reads, oldest first. */
  readings: ReadonlyMap<string, readonly Reading[]>
  /** Every verdict stored for each judged claim, newest first. */
  verdicts: ReadonlyMap<string, readonly Awaited<ReturnType<typeof storedVerdicts>>[number][]>
  /** Each claim's newest status-change row: its recorded status. */
  changes: ReadonlyMap<string, typeof tables.claimStatusChanges.$inferSelect>
  judged_through: string | null
}

/**
 * Four queries however many claims. Asked per claim it was five or more each, and the
 * theses payload took five seconds and held a compute slot for all of them (#1166).
 */
export async function claimStore(db: PipelineDb, claims: readonly ClaimDef[]): Promise<ClaimStore> {
  const judged = claims.filter((c) => c.spec.kind === 'judged').map((c) => c.id)
  const [readings, verdicts, changes, judged_through] = await Promise.all([
    storedReadings(db, claims),
    storedVerdicts(db, judged),
    latestStatusChanges(
      db,
      claims.map((c) => c.id),
    ),
    judged.length ? judgedThrough(db) : null,
  ])
  return {
    readings: Map.groupBy(readings, (r) => r.claim_id),
    verdicts: Map.groupBy(verdicts, (v) => v.claim_id),
    changes: new Map(changes.map((c) => [c.claim_id, c])),
    judged_through,
  }
}

async function storedReadings(db: PipelineDb, claims: readonly ClaimDef[]): Promise<Reading[]> {
  const spans = claims.map((c) => ({ id: c.id, back: `-${historyDays(c)} days` }))
  const rows = await db.all<typeof tables.claimReadings.$inferSelect>(sql`
    SELECT r.*
    FROM json_each(${JSON.stringify(spans)}) AS c
    CROSS JOIN claim_readings AS r
      ON r.claim_id = json_extract(c.value, '$.id')
      AND r.date >= date(
        (SELECT max(date) FROM claim_readings WHERE claim_id = json_extract(c.value, '$.id')),
        json_extract(c.value, '$.back')
      )
    ORDER BY r.claim_id, r.date
  `)
  return rows.map((r) => {
    const detail = JSON.parse(r.detail) as {
      compare?: unknown
      void_reason?: unknown
      compare_unavailable?: unknown
      lab_set?: unknown
    }
    return {
      ...r,
      compare: typeof detail.compare === 'number' ? detail.compare : null,
      void_reason: typeof detail.void_reason === 'string' ? detail.void_reason : null,
      compare_unavailable:
        typeof detail.compare_unavailable === 'string' ? detail.compare_unavailable : null,
      lab_set: Array.isArray(detail.lab_set) ? detail.lab_set.join(',') : null,
    }
  })
}

/** A claim's readings as its page prints them: an index claim rebased on its high. */
export function asShown<R extends { date: string; value: number }>(
  claim: ClaimDef,
  readings: readonly R[],
): readonly R[] {
  return valueFormatOf(claim) === 'index' ? rebaseToHigh(readings, indexDays(claim)) : readings
}

function evaluationOf(
  claim: MeasuredClaim,
  readings: readonly StoredReading[],
  now: Date,
): ClaimEvaluation {
  const { fmt, comparatorName } = presentation(claim)
  const read = asShown(claim, readings)
  return staleGuard(claim, read, evaluateClaim(claim, read, fmt, comparatorName), now.toISOString())
}

async function storedVerdicts(db: PipelineDb, claimIds: readonly string[]) {
  if (claimIds.length === 0) return []
  const rows = await db
    .select()
    .from(tables.claimVerdicts)
    .where(inArray(tables.claimVerdicts.claim_id, [...claimIds]))
    .orderBy(desc(tables.claimVerdicts.detected_at))
  return rows.map((r) => ({
    ...r,
    provider: r.provider as CompanyId,
    facts: JSON.parse(r.facts) as Record<string, unknown>,
  })) satisfies StoredVerdict[]
}

/** A claim's status now, from whatever its kind stores. */
export function currentEvaluation(
  store: ClaimStore,
  thesis: ThesisDef,
  claim: ClaimDef,
  now: Date,
): ClaimEvaluation {
  const { spec } = claim
  return spec.kind === 'measured'
    ? evaluationOf({ ...claim, spec }, store.readings.get(claim.id) ?? [], now)
    : evaluateJudgedClaim(
        claim,
        thesis.company,
        store.verdicts.get(claim.id) ?? [],
        store.judged_through,
        now.toISOString(),
      )
}

async function writeReadings(
  db: PipelineDb,
  thesis: ThesisDef,
  claim: ClaimDef,
  deps: SignalDeps,
): Promise<number> {
  if (claim.spec.kind !== 'measured') return 0
  const all = await readSignal(db, thesis.company, claim, deps, historyDays(claim))
  const readings = recomputable(claim.spec) ? all : all.slice(-1)
  const computed_at = deps.now().toISOString()
  const rows = readings.map((r) => ({
    thesis_id: thesis.id,
    claim_id: claim.id,
    date: r.date,
    value: r.value,
    detail: JSON.stringify(r.detail),
    computed_at,
    source_url: r.source_url,
    fetched_at: r.fetched_at,
  }))
  for (const part of chunk(rows, Math.floor(D1_MAX_BOUND_PARAMS / READING_COLUMNS))) {
    await db
      .insert(tables.claimReadings)
      .values(part)
      .onConflictDoUpdate({
        target: [tables.claimReadings.claim_id, tables.claimReadings.date],
        set: {
          value: sql`excluded.value`,
          detail: sql`excluded.detail`,
          computed_at: sql`excluded.computed_at`,
          source_url: sql`excluded.source_url`,
          fetched_at: sql`excluded.fetched_at`,
        },
        setWhere: sql`excluded.value != ${tables.claimReadings.value} or excluded.detail != ${tables.claimReadings.detail}`,
      })
  }
  return rows.length
}

function latestStatusChanges(db: PipelineDb, claimIds: readonly string[]) {
  return db.all<typeof tables.claimStatusChanges.$inferSelect>(sql`
    SELECT s.*
    FROM json_each(${JSON.stringify(claimIds)}) AS c
    CROSS JOIN claim_status_changes AS s ON s.id = (
      SELECT id FROM claim_status_changes
      WHERE claim_id = c.value
      ORDER BY changed_at DESC
      LIMIT 1
    )
  `)
}

export async function evaluateTheses(
  db: PipelineDb,
  deps: SignalDeps,
  theses: readonly ThesisDef[] = THESES,
  opts: { judgedOnly?: boolean } = {},
): Promise<ClaimRun[]> {
  const runs: ClaimRun[] = []
  // Two claims read the live hiring history; read it once, and only if one runs.
  let history: Promise<HiringHistoryData> | undefined
  const run: SignalDeps = { ...deps, hiringHistory: () => (history ??= hiringHistoryFor(db, deps)) }
  for (const thesis of theses) {
    for (const claim of thesis.claims) {
      if (opts.judgedOnly && claim.spec.kind !== 'judged') continue
      const written = await writeReadings(db, thesis, claim, run)
      const store = await claimStore(db, [claim])
      const evaluation = currentEvaluation(store, thesis, claim, deps.now())
      const previous = store.changes.get(claim.id)
      const changed = previous?.status !== evaluation.status
      if (changed) {
        const changed_at = deps.now().toISOString()
        await db.insert(tables.claimStatusChanges).values({
          id: contentHash({ claim_id: claim.id, status: evaluation.status, changed_at }),
          thesis_id: thesis.id,
          claim_id: claim.id,
          status: evaluation.status,
          previous_status: previous?.status ?? null,
          reading_date: evaluation.reading_date,
          reason: evaluation.reason,
          changed_at,
          source_url: `https://frontierterm.com/theses/${thesis.id}`,
          fetched_at: changed_at,
        })
      }
      runs.push({
        claim_id: claim.id,
        readings_written: written,
        status: evaluation.status,
        changed,
      })
    }
  }
  return runs
}

/**
 * The `judge:applied` subscriber (layers/theses/server/plugins/theses-judged.ts): a
 * judge run's verdicts change only judged claims, so only those are evaluated
 * again, and the status log is updated here rather than on the next survey tick.
 */
export async function evaluateJudgedTheses(ctx: {
  db: PipelineDb
  sourcesYaml: string
  now: Date
}): Promise<void> {
  await evaluateTheses(ctx.db, { sourcesYaml: ctx.sourcesYaml, now: () => ctx.now }, undefined, {
    judgedOnly: true,
  })
}
