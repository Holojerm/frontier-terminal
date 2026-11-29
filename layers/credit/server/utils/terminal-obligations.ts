// The off-balance-sheet view behind /api/credit/obligations and get_off_balance_obligations:
// per tracked company and kind, the newest figure its filings state with the filing's own
// words, and every date before it (layers/credit/server/obligation-series.ts).

import { count, max } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { CREDIT_ISSUERS } from '../issuers'
import { latestPoint, obligationSeries, type SeriesPoint } from '../obligation-series'

export const OBLIGATIONS_CAVEAT =
  'Each figure is one the company states. They overlap, so we never add them up. Not investment advice.'

/** The cache key: the obligations and filings read. */
export async function obligationsStamp(db: PipelineDb): Promise<string> {
  const [[o], [f]] = await Promise.all([
    db
      .select({ n: count(), at: max(tables.offBalanceObligations.fetched_at) })
      .from(tables.offBalanceObligations),
    db
      .select({ n: count(), at: max(tables.obligationFilings.fetched_at) })
      .from(tables.obligationFilings),
  ])
  return `${o?.n ?? 0}:${o?.at ?? ''}:${f?.n ?? 0}:${f?.at ?? ''}`
}

const STANDING_GAPS: readonly CreditGap[] = [
  {
    id: 'tagged-only',
    title: 'Guarantees and backstops only where tagged',
    reason:
      'We read a guarantee, backstop or loss exposure only where the filing tags the figure in its XBRL data (the SEC’s tagged financial data). A lease not yet started is also read from the filing’s words.',
  },
  {
    id: 'private-vehicles',
    title: 'The campus vehicles’ own debt is not here',
    reason:
      'What the joint ventures and lessors owe their lenders is in no SEC filing. What the companies here have promised them is.',
  },
]

const point = (p: SeriesPoint) => {
  const r = p.rows[0]!
  return {
    as_of: p.as_of,
    value: p.value,
    after_period: p.after_period,
    accession_no: r.accession_no,
    form: r.form,
    filed: r.filed,
    source_url: r.source_url,
    fetched_at: r.fetched_at,
  }
}

export async function queryObligations(db: PipelineDb): Promise<ObligationsData> {
  const [rows, filings] = await Promise.all([
    db.select().from(tables.offBalanceObligations),
    db
      .select({
        ticker: tables.obligationFilings.ticker,
        status: tables.obligationFilings.status,
        n: count(),
      })
      .from(tables.obligationFilings)
      .groupBy(tables.obligationFilings.ticker, tables.obligationFilings.status),
  ])
  const series = obligationSeries(rows)
  const tally = (ticker: string, pending: boolean) =>
    filings
      .filter((f) => f.ticker === ticker && (f.status === 'pending') === pending)
      .reduce((n, f) => n + f.n, 0)

  const issuers: ObligationIssuer[] = CREDIT_ISSUERS.map((i) => ({
    ticker: i.ticker,
    name: i.name,
    role: i.role,
    filings_read: tally(i.ticker, false),
    filings_pending: tally(i.ticker, true),
    series: OBLIGATION_KINDS.flatMap((kind) => {
      const points = series.get(`${i.ticker}|${kind}`) ?? []
      const latest = latestPoint(points)
      if (!latest) return []
      return [
        {
          kind,
          label: OBLIGATION_KIND_LABELS[kind],
          latest: {
            ...point(latest),
            figures: latest.rows.map((r) => ({
              value: r.value,
              concept: r.concept,
              dims: r.dims,
              quote: r.quote,
            })),
          },
          history: points.map(point),
        },
      ]
    }),
  }))

  const silent = issuers.filter(
    (i) => i.series.length === 0 && i.filings_read > 0 && i.filings_pending === 0,
  )
  const pending = issuers.reduce((n, i) => n + i.filings_pending, 0)
  const gaps: CreditGap[] = [
    ...(silent.length
      ? [
          {
            id: 'none-stated',
            title: `${silent.map((i) => i.name).join(', ')}: none stated`,
            reason:
              'Their 10-Qs and 10-Ks since 2024 tag none of these obligations, and none says in words that it has leases not yet started.',
          },
        ]
      : []),
    ...(pending
      ? [
          {
            id: 'pending',
            title: `${pending.toLocaleString('en-US')} filings still to read`,
            reason:
              'We read the 10-Qs and 10-Ks back to 2024 a few an hour, so the older quarters fill in over the first days.',
          },
        ]
      : []),
    ...STANDING_GAPS,
  ]

  const newest = rows.reduce<string | null>(
    (at, r) => (at === null || r.fetched_at > at ? r.fetched_at : at),
    null,
  )
  return { as_of: newest, issuers, gaps, caveat: OBLIGATIONS_CAVEAT }
}
