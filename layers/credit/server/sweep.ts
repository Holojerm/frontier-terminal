// The sweep: every issuer's pricing term sheets, a month at a time, read only to build the
// new-issue curve (the median spread by rating and tenor, terminal-credit.ts) that a
// tracked issuer's move is measured against. One month is searched a run: this month
// again every six hours until a week after it ends, otherwise the newest month back to
// 2018 not yet searched. The search is EDGAR full-text search for "spread to benchmark"
// in Form FWP, which every term sheet in this dataset's layouts prints.

import { desc } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { addPending, HISTORY_FROM, searchAll, type CreditDeps } from './search'
import { ISSUER_BY_CIK } from './issuers'

/** This month is searched again once its last search is this old. */
const OPEN_REFRESH_MS = 6 * 3_600_000
/** A month is searched again until this long after it ends: late filings land then. */
const CLOSE_AFTER_MS = 7 * 86_400_000

const monthStart = (m: string) => `${m}-01`
function monthEnd(m: string): string {
  const [y, mo] = m.split('-').map(Number) as [number, number]
  return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10)
}
function prevMonth(m: string): string {
  const [y, mo] = m.split('-').map(Number) as [number, number]
  const d = new Date(Date.UTC(y, mo - 2, 1))
  return d.toISOString().slice(0, 7)
}

export const sweepUrl = (month: string, from = 0) =>
  `https://efts.sec.gov/LATEST/search-index?q=${encodeURIComponent('"spread to benchmark"')}&forms=FWP&dateRange=custom&startdt=${monthStart(month)}&enddt=${monthEnd(month)}${from ? `&from=${from}` : ''}`

/** The month this run searches, or null when every month to 2018 is done and none is open. */
export async function dueMonth(db: PipelineDb, now: Date): Promise<string | null> {
  const rows = await db
    .select()
    .from(tables.creditSweepMonths)
    .orderBy(desc(tables.creditSweepMonths.month))
  const byMonth = new Map(rows.map((r) => [r.month, r]))
  const first = HISTORY_FROM.slice(0, 7)
  // An open month (this one, or last month within a week of its end) due again.
  for (let m = now.toISOString().slice(0, 7); m >= first; m = prevMonth(m)) {
    const closes = Date.parse(`${monthEnd(m)}T23:59:59Z`) + CLOSE_AFTER_MS
    if (closes < now.getTime()) break
    const row = byMonth.get(m)
    if (
      !row ||
      (row.status === 'open' && now.getTime() - Date.parse(row.searched_at) > OPEN_REFRESH_MS)
    ) {
      return m
    }
  }
  for (let m = now.toISOString().slice(0, 7); m >= first; m = prevMonth(m)) {
    if (!byMonth.has(m)) return m
  }
  return null
}

export async function sweepMonth(
  db: PipelineDb,
  deps: CreditDeps,
): Promise<{ month: string | null; added: number }> {
  const month = await dueMonth(db, deps.now)
  if (!month) return { month: null, added: 0 }
  const { docs, total, complete } = await searchAll(
    deps.fetcher,
    'credit-sweep-search',
    (from) => sweepUrl(month, from),
    'term-sheet',
    (cik) => ISSUER_BY_CIK.has(cik),
  )
  const added = await addPending(db, docs, 'term-sheet', 'sweep', deps.now.toISOString())
  const closes = Date.parse(`${monthEnd(month)}T23:59:59Z`) + CLOSE_AFTER_MS
  const status = !complete ? 'partial' : closes < deps.now.getTime() ? 'done' : 'open'
  const row = { month, searched_at: deps.now.toISOString(), hits: total, status }
  await db
    .insert(tables.creditSweepMonths)
    .values(row)
    .onConflictDoUpdate({ target: tables.creditSweepMonths.month, set: row })
  return { month, added }
}
