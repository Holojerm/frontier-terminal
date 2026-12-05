// The credit view behind /api/credit and get_credit: each tracked company's deals with the
// spread at 5 and 10 years and the ratings it printed, and the market median by rating
// bucket a month, from every issuer's term sheets (layers/credit/server/spreads.ts).

import { and, count, eq, inArray, max, min, sql } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { campusOf } from '../campuses'
import { CREDIT_ISSUERS } from '../issuers'
import {
  bucketOf,
  countedTranche,
  medianBp,
  MIN_DEALS,
  RATING_BUCKETS,
  SPREAD_TENORS,
  spreadAt,
  type SpreadPoint,
} from '../spreads'

export const CREDIT_CAVEAT =
  'New-issue spreads, the day each deal priced. Not where the bonds trade now. Not investment advice.'

/** The cache key: the deals and documents read. */
export async function creditStamp(db: PipelineDb): Promise<string> {
  const [[o], [d]] = await Promise.all([
    db.select({ n: count(), at: max(tables.debtOfferings.fetched_at) }).from(tables.debtOfferings),
    db
      .select({ n: count(), at: max(tables.creditDocuments.fetched_at) })
      .from(tables.creditDocuments),
  ])
  return `${o?.n ?? 0}:${o?.at ?? ''}:${d?.n ?? 0}:${d?.at ?? ''}`
}

const STANDING_GAPS: readonly CreditGap[] = [
  {
    id: 'secondary-prices',
    title: 'No bond trade prices or CDS',
    reason:
      'A spread here is what the market charged on the day a deal priced. Where the bonds trade since, and credit default swap levels, come from licensed data we don’t publish.',
  },
  {
    id: 'private-debt',
    title: 'Private campus debt is not here',
    reason:
      'Bonds and loans of the campus vehicles (Meta’s Hyperion, the Stargate sites) are sold privately with no SEC filing. The companies that pay for those campuses are here.',
  },
]

export async function queryCredit(db: PipelineDb): Promise<CreditData> {
  const offerings = await db
    .select()
    .from(tables.debtOfferings)
    .where(eq(tables.debtOfferings.scope, 'tracked'))
    .orderBy(tables.debtOfferings.trade_date)
  const ids = offerings.map((o) => o.id)
  const tranches: (typeof tables.debtTranches.$inferSelect)[] = []
  for (let i = 0; i < ids.length; i += 90) {
    tranches.push(
      ...(await db
        .select()
        .from(tables.debtTranches)
        .where(inArray(tables.debtTranches.offering_id, ids.slice(i, i + 90)))
        .orderBy(tables.debtTranches.tenor_years)),
    )
  }
  const byOffering = new Map<string, typeof tranches>()
  for (const t of tranches)
    byOffering.set(t.offering_id, [...(byOffering.get(t.offering_id) ?? []), t])

  const market = await marketSeries(db)
  const marketOn = (bucket: string | null, date: string) => {
    if (!bucket) return null
    const s = market.find((m) => m.bucket === bucket && m.tenor === 5)
    return s?.points.find((p) => p.month === date.slice(0, 7))?.median_bp ?? null
  }

  const counted = (t: (typeof tranches)[number]): SpreadPoint | null =>
    t.currency === 'USD' &&
    t.rate_type === 'fixed' &&
    t.benchmark_kind === 'treasury' &&
    t.check !== 'mismatch' &&
    t.spread_bp !== null
      ? { tenor_years: t.tenor_years, spread_bp: t.spread_bp }
      : null

  const issuers: CreditIssuerView[] = CREDIT_ISSUERS.map((issuer) => {
    const deals: CreditDeal[] = offerings
      .filter((o) => o.cik === String(Number(issuer.cik)))
      .map((o) => {
        const ts = byOffering.get(o.id) ?? []
        // A term sheet's stated spreads; an 8-K note's derived one stands only for itself.
        const pts = ts
          .filter((t) => (o.basis === 'term-sheet' ? t.spread_basis === 'stated' : true))
          .map(counted)
          .filter((p): p is SpreadPoint => p !== null)
        const usd = ts.filter((t) => t.currency === 'USD' && t.principal !== null)
        return {
          offering_id: o.id,
          trade_date: o.trade_date,
          form: o.form,
          basis: o.basis,
          accession_no: o.accession_no,
          moodys: o.moodys,
          sp: o.sp,
          fitch: o.fitch,
          outlooks: { moodys: o.moodys_outlook, sp: o.sp_outlook, fitch: o.fitch_outlook },
          composite: creditNotchLabel(o.rating_notch),
          grade: creditGrade(o.rating_notch),
          spread_5y: spreadAt(pts, 5),
          spread_10y: spreadAt(pts, 10),
          market_5y:
            o.basis === 'term-sheet' ? marketOn(bucketOf(o.rating_notch), o.trade_date) : null,
          principal_usd: usd.length ? usd.reduce((n, t) => n + t.principal!, 0) : null,
          tranches: ts.map((t) => ({
            label: t.label,
            currency: t.currency,
            principal: t.principal,
            maturity: t.maturity,
            tenor_years: t.tenor_years,
            coupon: t.coupon,
            rate_type: t.rate_type,
            spread_bp: t.spread_bp,
            spread_basis: t.spread_basis,
            benchmark: t.benchmark,
            yield: t.yield,
            check: t.check,
            cusip: t.cusip,
            quote: t.quote,
          })),
          campus: campusOf(o.accession_no),
          source_url: o.source_url,
          fetched_at: o.fetched_at,
        }
      })
    const withSpread = (k: 'spread_5y' | 'spread_10y') =>
      deals.filter((d) => d.basis === 'term-sheet' && d[k] !== null)
    const change = (k: 'spread_5y' | 'spread_10y') => {
      const list = withSpread(k)
      const [a, b] = [list.at(-2), list.at(-1)]
      return a && b ? b[k]! - a[k]! : null
    }
    return {
      ticker: issuer.ticker,
      name: issuer.name,
      role: issuer.role,
      filings: issuer.filings,
      deals,
      latest_priced:
        deals.findLast((d) => d.spread_5y !== null || d.spread_10y !== null)?.offering_id ?? null,
      change_5y: change('spread_5y'),
      change_10y: change('spread_10y'),
    }
  })

  const [sweep] = await db
    .select({ months: count(), oldest: min(tables.creditSweepMonths.month) })
    .from(tables.creditSweepMonths)
  const [held] = await db
    .select({ n: count() })
    .from(tables.debtOfferings)
    .where(eq(tables.debtOfferings.basis, 'term-sheet'))
  const [pending] = await db
    .select({ n: count() })
    .from(tables.creditDocuments)
    .where(eq(tables.creditDocuments.status, 'pending'))

  const gaps: CreditGap[] = [
    ...issuers
      .filter((i) => i.deals.length === 0)
      .map((i) => ({
        id: `issuer:${i.ticker}`,
        title: `${i.name}: no deal read yet`,
        reason:
          i.filings === 'term-sheet'
            ? 'No pricing term sheet of its own since 2018 has been read. It may not have issued registered notes in that time, or its filings are still waiting to be read.'
            : 'No 8-K pricing release for straight notes has been read. Its notes may be convertible, which are left out, or not yet read.',
      })),
    ...(pending?.n
      ? [
          {
            id: 'pending',
            title: `${pending.n.toLocaleString('en-US')} filings still to read`,
            reason:
              'The reader works back to 2018 a few dozen filings an hour, so the older months and the market medians fill in over the first days.',
          },
        ]
      : []),
    ...STANDING_GAPS,
  ]

  const newest =
    offerings
      .map((o) => o.fetched_at)
      .sort()
      .at(-1) ?? null
  return {
    as_of: newest,
    issuers,
    market,
    coverage: {
      months: sweep?.months ?? 0,
      oldest_month: sweep?.oldest ?? null,
      deals: held?.n ?? 0,
    },
    gaps,
    caveat: CREDIT_CAVEAT,
  }
}

/**
 * The market median by rating bucket and tenor, a month: every term-sheet deal's spread at
 * the tenor (spreadAt), the median of those priced that month in the bucket, where at least
 * MIN_DEALS deals have one.
 */
export async function marketSeries(db: PipelineDb): Promise<CreditMarketSeries[]> {
  const rows = await db
    .select({
      offering_id: tables.debtTranches.offering_id,
      month: sql<string>`substr(${tables.debtTranches.trade_date}, 1, 7)`,
      tenor_years: tables.debtTranches.tenor_years,
      spread_bp: tables.debtTranches.spread_bp,
      notch: tables.debtOfferings.rating_notch,
    })
    .from(tables.debtTranches)
    .innerJoin(tables.debtOfferings, eq(tables.debtOfferings.id, tables.debtTranches.offering_id))
    .where(and(eq(tables.debtOfferings.basis, 'term-sheet'), countedTranche()))
  const deals = new Map<string, { month: string; bucket: string | null; points: SpreadPoint[] }>()
  for (const r of rows) {
    if (r.spread_bp === null) continue
    const d = deals.get(r.offering_id) ?? { month: r.month, bucket: bucketOf(r.notch), points: [] }
    d.points.push({ tenor_years: r.tenor_years, spread_bp: r.spread_bp })
    deals.set(r.offering_id, d)
  }
  const out: CreditMarketSeries[] = []
  for (const b of RATING_BUCKETS) {
    for (const tenor of SPREAD_TENORS) {
      const byMonth = new Map<string, number[]>()
      for (const d of deals.values()) {
        if (d.bucket !== b.id) continue
        const s = spreadAt(d.points, tenor)
        if (s === null) continue
        byMonth.set(d.month, [...(byMonth.get(d.month) ?? []), s])
      }
      const points = [...byMonth.entries()]
        .filter(([, xs]) => xs.length >= MIN_DEALS)
        .sort(([a], [z]) => a.localeCompare(z))
        .map(([month, xs]) => ({ month, median_bp: medianBp(xs)!, deals: xs.length }))
      out.push({ bucket: b.id, label: b.label, tenor, points })
    }
  }
  return out
}
