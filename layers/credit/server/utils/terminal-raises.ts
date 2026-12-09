// The capital-raises view behind /api/credit/raises and get_capital_raises: per tracked
// company, every raise since RAISES_SINCE as its filings state it, newest first. Straight
// notes come from debt_offerings (term sheets, pricing releases, closing 8-Ks); the rest from
// capital_raises, one entry per series (a convertible's pricing and closing are one).

import { and, count, eq, gte, max } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { CREDIT_ISSUERS } from '../issuers'
import { RAISES_SINCE } from '../raises'

export const RAISES_CAVEAT =
  'Each raise is as its filing states it, on the day it states. A loan is what the lenders committed, not what was drawn, and a program is the most it may sell, not money raised: the totals keep the three apart and count US dollars only. Not investment advice.'

/** How many unread filings the payload lists; the count is in each company's tally. */
const UNREAD_LISTED = 40

/** The cache key: the raises, the notes and the filings read. */
export async function raisesStamp(db: PipelineDb): Promise<string> {
  const [[r], [f], [d]] = await Promise.all([
    db.select({ n: count(), at: max(tables.capitalRaises.fetched_at) }).from(tables.capitalRaises),
    db.select({ n: count(), at: max(tables.raiseFilings.fetched_at) }).from(tables.raiseFilings),
    db.select({ n: count(), at: max(tables.debtTranches.fetched_at) }).from(tables.debtTranches),
  ])
  return [r, f, d].map((x) => `${x?.n ?? 0}:${x?.at ?? ''}`).join(':')
}

type RaiseRow = typeof tables.capitalRaises.$inferSelect

/** One entry per series: its newest row, with the days it priced and closed. */
function seriesViews(rows: readonly RaiseRow[]): RaiseView[] {
  const bySeries = new Map<string, RaiseRow[]>()
  for (const r of rows) bySeries.set(r.series_key, [...(bySeries.get(r.series_key) ?? []), r])
  return [...bySeries.values()].map((group) => {
    const sorted = [...group].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    const r = sorted.at(-1)!
    const priced = sorted.filter((x) => x.event === 'priced')
    const closed = sorted.filter((x) => x.event === 'closed')
    return {
      instrument: r.instrument as RaiseView['instrument'],
      class: r.class as RaiseView['class'],
      event: r.event as RaiseView['event'],
      date: r.date,
      priced_on: priced[0]?.date ?? null,
      closed_on: closed.at(-1)?.date ?? null,
      currency: r.currency,
      amount: r.amount,
      amount_basis: r.amount_basis as RaiseView['amount_basis'],
      shares: r.shares,
      price: r.price,
      reference_price: r.reference_price ?? priced[0]?.reference_price ?? null,
      reference_date: r.reference_date ?? priced[0]?.reference_date ?? null,
      coupon: r.coupon,
      maturity: r.maturity,
      conversion_price: r.conversion_price ?? priced[0]?.conversion_price ?? null,
      conversion_premium_pct: r.conversion_premium_pct ?? priced[0]?.conversion_premium_pct ?? null,
      warrants: r.warrants,
      warrant_strike: r.warrant_strike,
      warrant_expiry: r.warrant_expiry,
      label: r.label,
      quote: r.quote,
      accession_no: r.accession_no,
      form: r.form,
      source_url: r.source_url,
      fetched_at: r.fetched_at,
    }
  })
}

const byDateDesc = (a: { date: string }, b: { date: string }) =>
  a.date < b.date ? 1 : a.date > b.date ? -1 : 0

export async function queryRaises(db: PipelineDb): Promise<RaisesData> {
  const [raises, notes, filings, unread] = await Promise.all([
    db.select().from(tables.capitalRaises).where(gte(tables.capitalRaises.date, RAISES_SINCE)),
    db
      .select({
        cik: tables.debtTranches.cik,
        date: tables.debtTranches.trade_date,
        basis: tables.debtOfferings.basis,
        currency: tables.debtTranches.currency,
        principal: tables.debtTranches.principal,
        coupon: tables.debtTranches.coupon,
        maturity: tables.debtTranches.maturity,
        label: tables.debtTranches.label,
        quote: tables.debtTranches.quote,
        accession_no: tables.debtOfferings.accession_no,
        form: tables.debtOfferings.form,
        source_url: tables.debtTranches.source_url,
        fetched_at: tables.debtTranches.fetched_at,
      })
      .from(tables.debtTranches)
      .innerJoin(tables.debtOfferings, eq(tables.debtOfferings.id, tables.debtTranches.offering_id))
      .where(
        and(
          eq(tables.debtOfferings.scope, 'tracked'),
          gte(tables.debtTranches.trade_date, RAISES_SINCE),
        ),
      ),
    db
      .select({
        ticker: tables.raiseFilings.ticker,
        status: tables.raiseFilings.status,
        n: count(),
      })
      .from(tables.raiseFilings)
      .groupBy(tables.raiseFilings.ticker, tables.raiseFilings.status),
    db.select().from(tables.raiseFilings).where(eq(tables.raiseFilings.status, 'unread')),
  ])

  const tally = (ticker: string, ...statuses: string[]) =>
    filings
      .filter((f) => f.ticker === ticker && statuses.includes(f.status))
      .reduce((n, f) => n + f.n, 0)

  const issuers: RaiseIssuer[] = CREDIT_ISSUERS.map((i) => {
    const cik = String(Number(i.cik))
    const views: RaiseView[] = [
      ...seriesViews(raises.filter((r) => r.cik === cik)),
      ...notes
        .filter((n) => n.cik === cik)
        .map((n): RaiseView => ({
          instrument: 'notes',
          class: 'debt',
          event: n.basis === 'closing-8k' ? 'closed' : 'priced',
          date: n.date,
          priced_on: n.basis === 'closing-8k' ? null : n.date,
          closed_on: n.basis === 'closing-8k' ? n.date : null,
          currency: n.currency,
          amount: n.principal,
          amount_basis: 'principal',
          shares: null,
          price: null,
          reference_price: null,
          reference_date: null,
          coupon: n.coupon,
          maturity: n.maturity,
          conversion_price: null,
          conversion_premium_pct: null,
          warrants: null,
          warrant_strike: null,
          warrant_expiry: null,
          label: n.label,
          quote: n.quote,
          accession_no: n.accession_no,
          form: n.form,
          source_url: n.source_url,
          fetched_at: n.fetched_at,
        })),
    ].sort(byDateDesc)
    const usd = (keep: (v: RaiseView) => boolean) =>
      views
        .filter((v) => v.currency === 'USD' && v.amount !== null && keep(v))
        .reduce((n, v) => n + v.amount!, 0)
    return {
      ticker: i.ticker,
      name: i.name,
      role: i.role,
      totals: {
        raised_usd: usd(
          (v) => v.amount_basis === 'principal' || v.amount_basis === 'gross-proceeds',
        ),
        committed_usd: usd((v) => v.amount_basis === 'commitment'),
        programs_usd: usd((v) => v.amount_basis === 'program-size'),
      },
      filings: {
        read: tally(i.ticker, 'read'),
        not_a_raise: tally(i.ticker, 'not-a-raise'),
        unread: tally(i.ticker, 'unread'),
        pending: tally(i.ticker, 'pending', 'failed'),
      },
      raises: views,
    }
  })

  const unreadList: UnreadRaiseFiling[] = [...unread]
    .sort((a, b) => (a.filed < b.filed ? 1 : a.filed > b.filed ? -1 : 0))
    .slice(0, UNREAD_LISTED)
    .map((f) => ({
      ticker: f.ticker,
      form: f.form,
      filed: f.filed,
      accession_no: f.accession_no,
      detail: f.detail,
      source_url: f.source_url,
    }))
  const pending = issuers.reduce((n, i) => n + i.filings.pending, 0)
  const gaps: CreditGap[] = [
    ...(unread.length
      ? [
          {
            id: 'unread',
            title: `${unread.length.toLocaleString('en-US')} filings not read`,
            reason:
              'Each reports a raise or an amendment in a shape the reader doesn’t know yet, so it is left out rather than guessed at. The newest are listed in unread, with their links.',
          },
        ]
      : []),
    ...(pending
      ? [
          {
            id: 'pending',
            title: `${pending.toLocaleString('en-US')} filings still to read`,
            reason:
              'We read the 8-Ks and prospectus supplements back to 2024 a few an hour, newest first, so the older raises fill in over the first days.',
          },
        ]
      : []),
    {
      id: 'private-markets',
      title: 'Money raised outside SEC filings is not here',
      reason:
        'A private company’s rounds, a campus vehicle’s own loans and a foreign filer’s home-market deals file nothing with the SEC. The press-reported rounds are in /api/reported.',
    },
  ]

  const newest = [...raises, ...notes].reduce<string | null>(
    (at, r) => (at === null || r.fetched_at > at ? r.fetched_at : at),
    null,
  )
  return {
    as_of: newest,
    since: RAISES_SINCE,
    issuers,
    unread: unreadList,
    gaps,
    caveat: RAISES_CAVEAT,
  }
}
