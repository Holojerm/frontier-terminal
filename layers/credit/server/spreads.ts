// The numbers the credit page, alert and signal derive from stored tranches. Nothing here
// is stored: each is computed from debt_tranches on read.
//
// - A deal's spread at a set tenor (5 or 10 years): linear between its two tranches
//   either side, or a tranche within MATCH_YEARS of it. Only fixed-rate USD tranches whose
//   spread the term sheet states over a Treasury and that pass the check count.
// - The market at a date: the median such spread at that tenor, in a rating bucket, over
//   every issuer's term sheets in the WINDOW_DAYS up to the date. Fewer than MIN_DEALS
//   deals is no reading.

import { and, eq, gte, inArray, isNotNull, lte, ne } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import { CREDIT_ISSUERS } from './issuers'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { median } from '#layers/core/shared/utils/median'

export const SPREAD_TENORS = [5, 10] as const
export type SpreadTenor = (typeof SPREAD_TENORS)[number]

/** A tranche this close to the tenor stands for it when none sits on the other side. */
export const MATCH_YEARS = 1
/** How far back the market median reads. */
export const WINDOW_DAYS = 45
/** Deals a market median needs. */
export const MIN_DEALS = 5

export interface SpreadPoint {
  tenor_years: number
  spread_bp: number
}

/** The deal's spread at `tenor`, or null when no tranche brackets it or sits within MATCH_YEARS. */
export function spreadAt(points: readonly SpreadPoint[], tenor: number): number | null {
  const pts = [...points].sort((a, b) => a.tenor_years - b.tenor_years)
  const below = pts.filter((p) => p.tenor_years <= tenor).at(-1)
  const above = pts.find((p) => p.tenor_years >= tenor)
  if (below && above) {
    if (above.tenor_years === below.tenor_years) return below.spread_bp
    const w = (tenor - below.tenor_years) / (above.tenor_years - below.tenor_years)
    return Math.round(below.spread_bp + w * (above.spread_bp - below.spread_bp))
  }
  const near = [below, above]
    .filter((p): p is SpreadPoint => !!p && Math.abs(p.tenor_years - tenor) <= MATCH_YEARS)
    .sort((a, b) => Math.abs(a.tenor_years - tenor) - Math.abs(b.tenor_years - tenor))[0]
  return near ? near.spread_bp : null
}

/** Rating buckets for the market median, by composite notch. */
export const RATING_BUCKETS = [
  { id: 'aa', label: 'AA and above', from: 1, to: 4 },
  { id: 'a', label: 'A', from: 5, to: 7 },
  { id: 'bbb', label: 'BBB', from: 8, to: 10 },
  { id: 'hy', label: 'High yield', from: 11, to: 21 },
] as const
export type RatingBucket = (typeof RATING_BUCKETS)[number]['id']

export const bucketOf = (notch: number | null): RatingBucket | null =>
  notch === null ? null : (RATING_BUCKETS.find((b) => notch >= b.from && notch <= b.to)?.id ?? null)

/** The conditions a tranche meets to count toward a spread. */
export const countedTranche = () =>
  and(
    eq(tables.debtTranches.currency, 'USD'),
    eq(tables.debtTranches.rate_type, 'fixed'),
    eq(tables.debtTranches.benchmark_kind, 'treasury'),
    eq(tables.debtTranches.spread_basis, 'stated'),
    ne(tables.debtTranches.check, 'mismatch'),
    isNotNull(tables.debtTranches.spread_bp),
  )

/** Each deal's counted spread points, by offering id. */
export async function dealPoints(
  db: PipelineDb,
  offeringIds: readonly string[],
): Promise<Map<string, SpreadPoint[]>> {
  const out = new Map<string, SpreadPoint[]>()
  for (let i = 0; i < offeringIds.length; i += 80) {
    const rows = await db
      .select({
        offering_id: tables.debtTranches.offering_id,
        tenor_years: tables.debtTranches.tenor_years,
        spread_bp: tables.debtTranches.spread_bp,
      })
      .from(tables.debtTranches)
      .where(
        and(
          inArray(tables.debtTranches.offering_id, offeringIds.slice(i, i + 80)),
          countedTranche(),
        ),
      )
    for (const r of rows) {
      if (r.spread_bp === null) continue
      const list = out.get(r.offering_id) ?? []
      list.push({ tenor_years: r.tenor_years, spread_bp: r.spread_bp })
      out.set(r.offering_id, list)
    }
  }
  return out
}

/** `median`, with an even count's mean rounded to a whole basis point. */
export function medianBp(xs: readonly number[]): number | null {
  const m = median(xs)
  return m === null || xs.length % 2 ? m : Math.round(m)
}

export interface MarketReading {
  bucket: RatingBucket
  tenor: SpreadTenor
  date: string
  median_bp: number
  deals: number
}

/** The market median at a tenor in a rating bucket over the WINDOW_DAYS to `date`; null under MIN_DEALS. */
export async function marketAt(
  db: PipelineDb,
  bucket: RatingBucket,
  tenor: SpreadTenor,
  date: string,
  excludeCik?: string,
): Promise<MarketReading | null> {
  const b = RATING_BUCKETS.find((x) => x.id === bucket)!
  const from = new Date(Date.parse(`${date}T00:00:00Z`) - WINDOW_DAYS * 86_400_000)
    .toISOString()
    .slice(0, 10)
  const offerings = await db
    .select({ id: tables.debtOfferings.id, cik: tables.debtOfferings.cik })
    .from(tables.debtOfferings)
    .where(
      and(
        eq(tables.debtOfferings.basis, 'term-sheet'),
        gte(tables.debtOfferings.trade_date, from),
        lte(tables.debtOfferings.trade_date, date),
        gte(tables.debtOfferings.rating_notch, b.from),
        lte(tables.debtOfferings.rating_notch, b.to),
      ),
    )
  const ids = offerings.filter((o) => o.cik !== excludeCik).map((o) => o.id)
  const points = await dealPoints(db, ids)
  const spreads = [...points.values()]
    .map((p) => spreadAt(p, tenor))
    .filter((s): s is number => s !== null)
  if (spreads.length < MIN_DEALS) return null
  return { bucket, tenor, date, median_bp: medianBp(spreads)!, deals: spreads.length }
}

/** The tracked companies that file a pricing term sheet, which is what repriceEvents reads. */
export const TERM_SHEET_TICKERS: readonly string[] = CREDIT_ISSUERS.filter(
  (i) => i.filings === 'term-sheet',
).map((i) => i.ticker)

/**
 * A tracked company's repricing events for the signals harness: each term sheet whose
 * 5-year spread and the one of the company's term sheet before it can both be read, dated
 * the day it was filed (when the public could read it), valued at the change in basis points.
 */
export async function repriceEvents(
  db: PipelineDb,
  ticker: string,
): Promise<{ date: string; value: number }[]> {
  const offerings = await db
    .select({
      id: tables.debtOfferings.id,
      filed: tables.debtOfferings.filed,
      trade_date: tables.debtOfferings.trade_date,
    })
    .from(tables.debtOfferings)
    .where(
      and(
        eq(tables.debtOfferings.ticker, ticker),
        eq(tables.debtOfferings.basis, 'term-sheet'),
        eq(tables.debtOfferings.scope, 'tracked'),
      ),
    )
    .orderBy(tables.debtOfferings.trade_date)
  const points = await dealPoints(
    db,
    offerings.map((o) => o.id),
  )
  const events: { date: string; value: number }[] = []
  let prev: number | null = null
  for (const o of offerings) {
    const s = spreadAt(points.get(o.id) ?? [], 5)
    if (s === null) continue
    if (prev !== null) events.push({ date: o.filed, value: s - prev })
    prev = s
  }
  return events
}
