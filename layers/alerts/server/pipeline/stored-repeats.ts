// The stored side of "one event, one alert" (shared/utils/alert-repeats.ts):
// the alerts stored on given days, ready to rank, for the feed that hides
// repeats and for the judge's screen that stops storing them.

import { and, gte, inArray, lt, notInArray, or, sql, type SQL } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import type { ChangeRow } from '#layers/core/server/utils/contracts'
import { chunk, type PipelineDb } from '#layers/core/server/utils/pipeline-store'
import type { AlertSeverity } from '#layers/core/shared/utils/terminal-tiers'
import {
  NEVER_REPEAT_RULES,
  freshRepeats,
  repeatAlertIds,
  type RepeatCandidate,
} from '../../shared/utils/alert-repeats'

export const utcDay = (iso: string) => new Date(Date.parse(iso)).toISOString().slice(0, 10)
const nextDay = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)

function changeIds(text: string): string[] {
  try {
    const ids = JSON.parse(text) as unknown
    return Array.isArray(ids) ? ids.map(String) : []
  } catch {
    return []
  }
}

/**
 * Every alert stored on `days` (UTC) that can repeat or be repeated, minus
 * `skip`, with what it cites. `where` narrows them further (an as-of cut).
 */
export async function storedRepeatCandidates(
  db: PipelineDb,
  days: readonly string[],
  skip: ReadonlySet<string> = new Set(),
  where?: SQL,
): Promise<RepeatCandidate[]> {
  const alerts: Omit<typeof tables.alerts.$inferSelect, 'headline' | 'explanation'>[] = []
  // Two bound parameters a day: forty days stay under D1's hundred.
  for (const group of chunk(days, 40)) {
    const rows = await db
      .select()
      .from(tables.alerts)
      .where(
        and(
          or(
            ...group.map((d) =>
              and(gte(tables.alerts.created_at, d), lt(tables.alerts.created_at, nextDay(d))),
            ),
          ),
          notInArray(tables.alerts.rule, [...NEVER_REPEAT_RULES]),
          where,
        ),
      )
    alerts.push(...rows.filter((r) => !skip.has(r.id)))
  }
  const cited = new Map<string, { entity_key: string; change_type: string }>()
  const wanted = [...new Set(alerts.flatMap((a) => changeIds(a.change_ids)))]
  for (const slice of chunk(wanted, 90)) {
    const rows = await db
      .select({
        id: tables.changes.id,
        entity_key: tables.changes.entity_key,
        change_type: tables.changes.change_type,
      })
      .from(tables.changes)
      .where(inArray(tables.changes.id, slice))
    for (const r of rows) cited.set(r.id, r)
  }
  return alerts.map((a) => ({
    id: a.id,
    severity: a.severity as AlertSeverity,
    rule: a.rule,
    created_at: a.created_at,
    cites: changeIds(a.change_ids).flatMap((id) => cited.get(id) ?? []),
  }))
}

/**
 * The judge's alerts minus the ones that repeat an alert stored on their day
 * (most often the model floor's launch alert, written the tick the model was
 * listed) or a better one of the same run. For the judge's screen
 * (layers/terminal/server/pipeline/judge/screen.ts), before the alerts are
 * stamped and stored. created_at is what buildAlertRows will stamp: the newest
 * fetched_at among the cited rows.
 */
export async function withoutJudgeRepeats<
  A extends { severity: AlertSeverity; change_ids: readonly string[] },
>(db: PipelineDb, alerts: readonly A[], cited: readonly ChangeRow[]): Promise<A[]> {
  const byId = new Map(cited.map((c) => [c.id, c]))
  const fresh: RepeatCandidate[] = alerts.map((a, i) => {
    const rows = a.change_ids.flatMap((id) => byId.get(id) ?? [])
    const newest = rows.reduce(
      (m, c) => (Date.parse(c.fetched_at) > Date.parse(m) ? c.fetched_at : m),
      rows[0]?.fetched_at ?? new Date(0).toISOString(),
    )
    return {
      id: `fresh:${i}`,
      severity: a.severity,
      rule: 'agent-judge',
      created_at: newest,
      cites: rows,
    }
  })
  const days = [...new Set(fresh.filter((f) => f.cites.length).map((f) => utcDay(f.created_at)))]
  if (days.length === 0) return [...alerts]
  // Against what is stored and against each other: two in one batch citing the same changes
  // store once, the one ranked higher.
  const repeats = freshRepeats(fresh, await storedRepeatCandidates(db, days))
  return alerts.filter((_, i) => !repeats.has(`fresh:${i}`))
}

/**
 * The ids of every stored alert that repeats another of its day (alert-repeats.ts), read in
 * one query with what each cites. `where` narrows which alerts are ranked (an as-of cut).
 * /api/alerts counts its total after hiding these, so "47 of 229" can't sit under a list
 * that never reaches 229.
 */
export async function readRepeatIds(db: PipelineDb, where?: SQL): Promise<ReadonlySet<string>> {
  const rows = await db.all<{
    id: string
    severity: string
    rule: string
    created_at: string
    entity_key: string
    change_type: string
  }>(sql`
    SELECT alerts.id AS id, alerts.severity AS severity, alerts.rule AS rule,
      alerts.created_at AS created_at, changes.entity_key AS entity_key,
      changes.change_type AS change_type
    FROM alerts, json_each(alerts.change_ids) AS cited
    JOIN changes ON changes.id = cited.value
    WHERE alerts.rule NOT IN (SELECT value FROM json_each(${JSON.stringify([...NEVER_REPEAT_RULES])}))
      ${where ? sql`AND ${where}` : sql``}
  `)
  const byId = new Map<
    string,
    RepeatCandidate & { cites: { entity_key: string; change_type: string }[] }
  >()
  for (const r of rows) {
    const a = byId.get(r.id) ?? {
      id: r.id,
      severity: r.severity as AlertSeverity,
      rule: r.rule,
      created_at: r.created_at,
      cites: [],
    }
    a.cites.push({ entity_key: r.entity_key, change_type: r.change_type })
    byId.set(r.id, a)
  }
  return repeatAlertIds([...byId.values()])
}

/** Moves with every alert stored. Alerts and the changes they cite are append-only. */
export async function alertsVersion(db: PipelineDb): Promise<string> {
  const [row] = await db.all<{ n: number | null; newest: string | null }>(sql`
    SELECT
      (SELECT n FROM row_counts WHERE table_name = 'alerts' AND key = '') AS n,
      (SELECT max(recorded_at) FROM alerts) AS newest
  `)
  return `${row?.n ?? 0}:${row?.newest ?? ''}`
}

/**
 * `readRepeatIds` over the whole store, kept until another alert is stored. Every alerts
 * payload and both halves of the overview need it, and read each time it was the most
 * expensive query D1 ran: 4,800 times a day, for about ten new alerts (#1170).
 *
 * Only a finished read is kept, never the promise (source-lookups.ts says why).
 */
export function keptRepeatIds(read: (db: PipelineDb) => Promise<ReadonlySet<string>>) {
  let kept: { version: string; ids: ReadonlySet<string> } | undefined
  return async (db: PipelineDb): Promise<ReadonlySet<string>> => {
    // Before the read, so an alert stored between the two leaves the ids newer than their version.
    const version = await alertsVersion(db)
    if (kept?.version === version) return kept.ids
    const ids = await read(db)
    kept = { version, ids }
    return ids
  }
}

/** The isolate's copy. */
export const repeatIds = keptRepeatIds((db) => readRepeatIds(db))
