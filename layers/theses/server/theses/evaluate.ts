// The thesis layer's status writer: after each survey tick (and each judge run,
// for the judged claims), store every measured claim's readings and append a
// status-change row for any claim whose status moved. Readings are upserted (a
// recomputed day with revised inputs is rewritten; an identical one is left
// alone, computed_at included); status changes are append-only.

import { and, desc, eq, gte, sql } from 'drizzle-orm'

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
import { daysBefore } from '#layers/adoption/server/utils/terminal-rankings'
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

/** Stored readings a claim's rule reads, as the status rules take them. */
export async function storedReadings(
  db: PipelineDb,
  claim: ClaimDef,
): Promise<(StoredReading & typeof tables.claimReadings.$inferSelect)[]> {
  const [newest] = await db
    .select({ date: tables.claimReadings.date })
    .from(tables.claimReadings)
    .where(eq(tables.claimReadings.claim_id, claim.id))
    .orderBy(desc(tables.claimReadings.date))
    .limit(1)
  if (!newest) return []
  const rows = await db
    .select()
    .from(tables.claimReadings)
    .where(
      and(
        eq(tables.claimReadings.claim_id, claim.id),
        gte(tables.claimReadings.date, daysBefore(newest.date, historyDays(claim))),
      ),
    )
    .orderBy(tables.claimReadings.date)
  const readings = rows.map((r) => {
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
  return readings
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

/** Every verdict stored for a judged claim, newest first. */
export async function storedVerdicts(db: PipelineDb, claim: ClaimDef) {
  const rows = await db
    .select()
    .from(tables.claimVerdicts)
    .where(eq(tables.claimVerdicts.claim_id, claim.id))
    .orderBy(desc(tables.claimVerdicts.detected_at))
  return rows.map((r) => ({
    ...r,
    provider: r.provider as CompanyId,
    facts: JSON.parse(r.facts) as Record<string, unknown>,
  })) satisfies StoredVerdict[]
}

/** A claim's status now, from whatever its kind stores. */
export async function currentEvaluation(
  db: PipelineDb,
  thesis: ThesisDef,
  claim: ClaimDef,
  now: Date,
): Promise<ClaimEvaluation> {
  const { spec } = claim
  if (spec.kind === 'measured') {
    return evaluationOf({ ...claim, spec }, await storedReadings(db, claim), now)
  }
  const [verdicts, through] = await Promise.all([storedVerdicts(db, claim), judgedThrough(db)])
  return evaluateJudgedClaim(claim, thesis.company, verdicts, through, now.toISOString())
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

/** The claim's newest status-change row: its recorded status. */
export async function latestStatusChange(db: PipelineDb, claimId: string) {
  const [row] = await db
    .select()
    .from(tables.claimStatusChanges)
    .where(eq(tables.claimStatusChanges.claim_id, claimId))
    .orderBy(desc(tables.claimStatusChanges.changed_at))
    .limit(1)
  return row ?? null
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
      const evaluation = await currentEvaluation(db, thesis, claim, deps.now())
      const previous = await latestStatusChange(db, claim.id)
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
