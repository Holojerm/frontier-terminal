// The Treasury par curve the credit reader keeps: one CSV a year from home.treasury.gov,
// public domain. This year's file is read again when the newest stored date is more than
// a day behind; earlier years from 2018 are read once each, one a run.

import { and, eq, gte, lte, max, min, sql } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import type { SourceFetcher } from '#layers/core/server/utils/pipeline-fetch'
import type { RawStore } from '#layers/core/server/utils/pipeline-raw'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { parseParCurve, parYieldAt } from './parse/treasury'

export const CURVE_FROM_YEAR = 2018

export const curveUrl = (year: number) =>
  `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${year}/all?type=daily_treasury_yield_curve&field_tdr_date_value=${year}&page&_format=csv`

/** A curve is read on the latest date on or before the trade date, at most this many days before. */
const CURVE_LOOKBACK_DAYS = 7

async function storeYear(
  db: PipelineDb,
  deps: { raw: RawStore; fetcher: SourceFetcher; now: Date },
  year: number,
): Promise<boolean> {
  const url = curveUrl(year)
  const res = await deps.fetcher({ source_id: `treasury-par-curve-${year}`, url, ext: 'csv' })
  if (!res.ok) throw new Error(`Treasury par curve ${year}: ${res.detail}`)
  const points = parseParCurve(res.text)
  if (points.length === 0) throw new Error(`Treasury par curve ${year}: no rows`)
  const fetched_at = deps.now.toISOString()
  await deps.raw.put(`credit/treasury/${year}/${fetched_at}.csv`, res.text, 'text/csv')
  // D1 binds at most 100 parameters a statement: 19 rows of five columns, and the update's one.
  for (let i = 0; i < points.length; i += 19) {
    await db
      .insert(tables.treasuryParCurve)
      .values(points.slice(i, i + 19).map((p) => ({ ...p, source_url: url, fetched_at })))
      .onConflictDoUpdate({
        target: [tables.treasuryParCurve.date, tables.treasuryParCurve.tenor_months],
        set: { yield: sql`excluded.yield`, fetched_at },
      })
  }
  return true
}

/** The years read this run. */
export async function readTreasuryYears(
  db: PipelineDb,
  deps: { raw: RawStore; fetcher: SourceFetcher; now: Date },
): Promise<number[]> {
  const read: number[] = []
  const thisYear = deps.now.getUTCFullYear()
  const [span] = await db
    .select({
      first: min(tables.treasuryParCurve.date),
      last: max(tables.treasuryParCurve.date),
    })
    .from(tables.treasuryParCurve)
  const behind =
    !span?.last || deps.now.getTime() - Date.parse(`${span.last}T00:00:00Z`) > 2 * 86_400_000
  if (behind && (await storeYear(db, deps, thisYear))) read.push(thisYear)
  const first = span?.first ? Number(span.first.slice(0, 4)) : thisYear
  for (let y = first - 1; y >= CURVE_FROM_YEAR; y--) {
    const [has] = await db
      .select({ date: min(tables.treasuryParCurve.date) })
      .from(tables.treasuryParCurve)
      .where(
        and(
          gte(tables.treasuryParCurve.date, `${y}-01-01`),
          lte(tables.treasuryParCurve.date, `${y}-12-31`),
        ),
      )
    if (has?.date) continue
    if (await storeYear(db, deps, y)) read.push(y)
    break
  }
  return read
}

/** The curve on the latest date on or before `date` (within a week), or null. */
export async function parCurveOn(
  db: PipelineDb,
  date: string,
): Promise<{ date: string; at: (years: number) => number | null } | null> {
  const floor = new Date(Date.parse(`${date}T00:00:00Z`) - CURVE_LOOKBACK_DAYS * 86_400_000)
    .toISOString()
    .slice(0, 10)
  const [latest] = await db
    .select({ date: max(tables.treasuryParCurve.date) })
    .from(tables.treasuryParCurve)
    .where(lte(tables.treasuryParCurve.date, date))
  if (!latest?.date || latest.date < floor) return null
  const rows = await db
    .select({
      tenor_months: tables.treasuryParCurve.tenor_months,
      yield: tables.treasuryParCurve.yield,
    })
    .from(tables.treasuryParCurve)
    .where(eq(tables.treasuryParCurve.date, latest.date))
  return { date: latest.date, at: (years) => parYieldAt(rows, years) }
}
