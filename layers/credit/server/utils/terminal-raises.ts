// The capital-raises view behind /api/credit/raises and get_capital_raises: per tracked
// company, every raise since RAISES_SINCE as its filings state it, newest first. Straight
// notes come from debt_offerings (term sheets, pricing releases, closing 8-Ks); the rest from
// capital_raises, one entry per deal (a pricing and its closing, a sale agreed and then closed). Beside
// them, the check: the financing inflows each cash-flow statement states for a span, against
// what the raises read for the same days add up to, and the at-the-market sales the periodic
// reports state. And the private companies' rounds, from their Form D notices, and the campus
// vehicles' notes, from the fund reports that hold them (terminal-spv.ts). Beside them, never
// added in, the private labs' rounds as the press reported them (press's reported rounds).

import { and, count, eq, gte, max } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { CREDIT_ISSUERS, PRIVATE_FILERS } from '../issuers'
import { periodStart } from '../parse/atm-sales'
import { RAISES_SINCE } from '../raises'
import {
  queryReportedRounds,
  reportedRoundsStamp,
} from '#layers/press/server/utils/terminal-reported-rounds'
import { queryCampusVehicles, spvStamp } from './terminal-spv'

export const RAISES_CAVEAT =
  'Each raise is as its filing states it, on the day it states. A loan is what the lenders committed, not what was drawn, and a program is the most it may sell, not money raised: the totals keep the three apart and count US dollars only. The cash-flow check puts each statement’s financing lines, as filed, beside the raises read for the same days: a gap there points to money raised in a way no filing read here reports. Not investment advice.'

/** How many unread filings the payload lists; the count is in each company's tally. */
const UNREAD_LISTED = 40

/** The cache key: the raises, the notes, the filings read, the cash flows, the Form Ds, the vehicles and the press rounds. */
export async function raisesStamp(db: PipelineDb): Promise<string> {
  const [[r], [f], [d], [c], [d2], spv, press] = await Promise.all([
    db.select({ n: count(), at: max(tables.capitalRaises.fetched_at) }).from(tables.capitalRaises),
    db.select({ n: count(), at: max(tables.raiseFilings.fetched_at) }).from(tables.raiseFilings),
    db.select({ n: count(), at: max(tables.debtTranches.fetched_at) }).from(tables.debtTranches),
    db
      .select({ n: count(), at: max(tables.cashFlowFilings.fetched_at) })
      .from(tables.cashFlowFilings),
    db.select({ n: count(), at: max(tables.formDFilings.fetched_at) }).from(tables.formDFilings),
    spvStamp(db),
    reportedRoundsStamp(db),
  ])
  return [...[r, f, d, c, d2].map((x) => `${x?.n ?? 0}:${x?.at ?? ''}`), spv, press].join(':')
}

/**
 * A gap either way is flagged above the larger of these: borrowing and share sales no raise
 * read explains, or raises read that the statement does not show (one deal counted twice).
 */
const FLAG_FLOOR = 250_000_000
const FLAG_SHARE = 0.2

type LineRow = typeof tables.financingLines.$inferSelect
type AtmRow = typeof tables.atmSales.$inferSelect
type NoticeRow = typeof tables.formDFilings.$inferSelect

/** Each period's sales once: the same sale restated in a later filing is the newest copy. */
function atmViews(rows: readonly AtmRow[]): AtmSaleView[] {
  const newest = new Map<string, AtmRow>()
  for (const r of rows) {
    const key = `${r.period_start}|${r.period_end}|${r.amount}|${r.amount_basis}`
    const had = newest.get(key)
    if (!had || r.filed > had.filed) newest.set(key, r)
  }
  return [...newest.values()]
    .sort(
      (a, b) =>
        b.period_end.localeCompare(a.period_end) || a.period_start.localeCompare(b.period_start),
    )
    .map((r) => ({
      period_start: r.period_start,
      period_end: r.period_end,
      months: r.months,
      shares: r.shares,
      currency: r.currency,
      amount: r.amount,
      amount_basis: r.amount_basis as AtmSaleView['amount_basis'],
      quote: r.quote,
      accession_no: r.accession_no,
      form: r.form,
      source_url: r.source_url,
      fetched_at: r.fetched_at,
    }))
}

/**
 * The spans to check, newest first: every fiscal year that starts on or after RAISES_SINCE,
 * and the longest span ending on the newest date if that is a year to date. Each from the
 * newest filing that states it, so a restated column replaces the first.
 */
function financingSpans(
  lines: readonly LineRow[],
  raises: readonly RaiseView[],
  atm: readonly AtmSaleView[],
): FinancingSpan[] {
  const bySpan = new Map<string, LineRow[]>()
  for (const l of lines) {
    const key = `${l.period_end}|${l.months}`
    bySpan.set(key, [...(bySpan.get(key) ?? []), l])
  }
  const spans: { end: string; months: number; rows: LineRow[] }[] = []
  for (const [key, rows] of bySpan) {
    const [end, months] = key.split('|') as [string, string]
    const filed = rows.reduce((at, r) => (r.filed > at ? r.filed : at), '')
    spans.push({ end, months: Number(months), rows: rows.filter((r) => r.filed === filed) })
  }
  const newestEnd = spans.reduce((at, s) => (s.end > at ? s.end : at), '')
  const latest = spans.filter((s) => s.end === newestEnd).sort((a, b) => b.months - a.months)[0]
  const keep = spans.filter(
    (s) => (s.months === 12 || s === latest) && periodStart(s.end, s.months) >= RAISES_SINCE,
  )
  return keep
    .sort((a, b) => b.end.localeCompare(a.end) || b.months - a.months)
    .map(({ end, months, rows }) => {
      const start = periodStart(end, months)
      const sum = (keep: (l: LineRow) => boolean) =>
        rows.filter(keep).reduce((t, l) => t + l.value, 0)
      const filed = {
        debt: sum((l) => l.bucket === 'debt'),
        short_term: sum((l) => l.bucket === 'short-term'),
        equity: sum((l) => l.bucket === 'equity'),
        atm: sum((l) => l.bucket === 'equity' && l.atm),
        partners: sum((l) => l.bucket === 'partners'),
      }
      const inSpan = raises.filter((r) => {
        const day = r.closed_on ?? r.date
        return day >= start && day <= end
      })
      const usd = (keep: (r: RaiseView) => boolean) =>
        inSpan
          .filter((r) => r.currency === 'USD' && r.amount !== null && keep(r))
          .reduce((t, r) => t + r.amount!, 0)
      const read = {
        debt: usd((r) => r.amount_basis === 'principal'),
        equity: usd((r) => r.amount_basis === 'gross-proceeds'),
        atm_sales: atm
          .filter((a) => a.currency === 'USD' && a.period_start === start && a.period_end === end)
          .reduce((t, a) => t + a.amount, 0),
        loans_signed: usd((r) => r.amount_basis === 'commitment'),
        non_usd: inSpan.filter((r) => r.currency !== 'USD').length,
      }
      const raised = filed.debt + filed.equity
      const unexplained = raised - (read.debt + read.equity + read.atm_sales)
      const bar = Math.max(FLAG_FLOOR, FLAG_SHARE * raised)
      const flag = unexplained > bar ? 'short' : -unexplained > bar ? 'over' : null
      const first = rows[0]!
      return {
        period_start: start,
        period_end: end,
        months,
        form: first.form,
        accession_no: first.accession_no,
        filed,
        read,
        unexplained,
        flag,
        flagged: flag !== null,
        lines: rows.map((l) => ({
          element: l.element,
          label: l.label,
          bucket: l.bucket as FinancingLineView['bucket'],
          atm: l.atm,
          value: l.value,
        })),
        source_url: first.source_url,
        fetched_at: first.fetched_at,
      }
    })
}

/** A private company's rounds: the newest notice of each offering, an amendment with its first. */
function privateOfferings(notices: readonly NoticeRow[]): PrivateOffering[] {
  const byAccession = new Map(notices.map((n) => [n.accession_no, n]))
  // A D/A may amend an earlier D/A: follow the chain to the first notice.
  const root = (n: NoticeRow): string => {
    let key = n.offering_key ?? n.accession_no
    for (let hops = 0; hops < 10; hops++) {
      const prev = byAccession.get(key)
      if (!prev || !prev.offering_key || prev.offering_key === key) break
      key = prev.offering_key
    }
    return key
  }
  const groups = new Map<string, NoticeRow[]>()
  for (const n of notices) groups.set(root(n), [...(groups.get(root(n)) ?? []), n])
  return [...groups]
    .map(([key, group]) => {
      const n = [...group].sort((a, b) => b.filed.localeCompare(a.filed))[0]!
      return {
        offering_key: key,
        form: n.form,
        filed: n.filed,
        notices: group.length,
        first_sale: n.first_sale,
        securities: n.securities ? n.securities.split(',').filter(Boolean) : [],
        exemptions: n.exemptions ? n.exemptions.split(',').filter(Boolean) : [],
        total_offering: n.total_offering,
        amount_sold: n.amount_sold ?? 0,
        remaining: n.remaining,
        investors: n.investors,
        clarification: n.clarification,
        accession_no: n.accession_no,
        source_url: n.source_url,
        fetched_at: n.fetched_at,
      }
    })
    .sort((a, b) => (b.first_sale ?? b.filed).localeCompare(a.first_sale ?? a.filed))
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
      filings: [...new Map(sorted.map((x) => [x.accession_no, x])).values()].map((x) => ({
        event: x.event as RaiseView['event'],
        date: x.date,
        accession_no: x.accession_no,
        form: x.form,
        source_url: x.source_url,
      })),
    }
  })
}

const byDateDesc = (a: { date: string }, b: { date: string }) =>
  a.date < b.date ? 1 : a.date > b.date ? -1 : 0

export async function queryRaises(db: PipelineDb): Promise<RaisesData> {
  const [raises, notes, filings, unread, lines, atm, periodic, notices, vehicles, reported] =
    await Promise.all([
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
        .innerJoin(
          tables.debtOfferings,
          eq(tables.debtOfferings.id, tables.debtTranches.offering_id),
        )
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
      db.select().from(tables.financingLines),
      db.select().from(tables.atmSales),
      db
        .select({
          ticker: tables.cashFlowFilings.ticker,
          status: tables.cashFlowFilings.status,
          n: count(),
        })
        .from(tables.cashFlowFilings)
        .groupBy(tables.cashFlowFilings.ticker, tables.cashFlowFilings.status),
      db.select().from(tables.formDFilings),
      queryCampusVehicles(db),
      queryReportedRounds(db),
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
          filings: [
            {
              event: n.basis === 'closing-8k' ? 'closed' : 'priced',
              date: n.date,
              accession_no: n.accession_no,
              form: n.form,
              source_url: n.source_url,
            },
          ],
        })),
    ].sort(byDateDesc)
    const usd = (keep: (v: RaiseView) => boolean) =>
      views
        .filter((v) => v.currency === 'USD' && v.amount !== null && keep(v))
        .reduce((n, v) => n + v.amount!, 0)
    const sales = atmViews(atm.filter((a) => a.cik === cik))
    const periodicTally = (...statuses: string[]) =>
      periodic
        .filter((f) => f.ticker === i.ticker && statuses.includes(f.status))
        .reduce((n, f) => n + f.n, 0)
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
      atm_sales: sales,
      financing: financingSpans(
        lines.filter((l) => l.cik === cik),
        views,
        sales,
      ),
      periodic: {
        read: periodicTally('read'),
        none: periodicTally('none'),
        pending: periodicTally('pending', 'failed'),
      },
    }
  })

  const privateRaisers: PrivateRaiser[] = PRIVATE_FILERS.map((p) => {
    const mine = notices.filter((n) => n.entity_id === p.entity_id)
    const read = mine.filter((n) => n.status === 'read')
    const offerings = privateOfferings(read)
    return {
      entity_id: p.entity_id,
      name: p.name,
      cik: p.cik,
      sold_usd: offerings
        .filter((o) => (o.first_sale ?? o.filed) >= RAISES_SINCE)
        .reduce((t, o) => t + o.amount_sold, 0),
      offerings,
      notices: { read: read.length, pending: mine.length - read.length },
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
  const periodicPending = issuers.reduce((n, i) => n + i.periodic.pending, 0)
  const flagged = issuers.reduce(
    (n, i) => n + i.financing.filter((f) => f.flag === 'short').length,
    0,
  )
  const over = issuers.reduce((n, i) => n + i.financing.filter((f) => f.flag === 'over').length, 0)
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
    ...(flagged
      ? [
          {
            id: 'unexplained',
            title: `${flagged.toLocaleString('en-US')} ${flagged === 1 ? 'period' : 'periods'} where the cash-flow statement shows more raised than the raises read`,
            reason:
              'The company’s own statement shows more borrowed or more shares sold than the notes, convertibles and share sales read for the same days. Draws on loans signed, notes sold outside a filing the reader knows, and non-dollar deals are the usual causes; each period in financing says which lines it filed.',
          },
        ]
      : []),
    ...(over
      ? [
          {
            id: 'overcounted',
            title: `${over.toLocaleString('en-US')} ${over === 1 ? 'period' : 'periods'} where the raises read add up to more than the cash-flow statement shows`,
            reason:
              'The notes, convertibles and share sales read for these days come to more than the company’s own statement says it borrowed and sold. One deal read twice, a raise misread, or proceeds booked in another period are the usual causes; each period in financing lists the raises read beside the lines filed.',
          },
        ]
      : []),
    ...(periodicPending
      ? [
          {
            id: 'periodic-pending',
            title: `${periodicPending.toLocaleString('en-US')} 10-Qs, 10-Ks and 20-Fs still to read`,
            reason:
              'We read the cash-flow statements a few an hour, newest first, so the check fills in over the first days.',
          },
        ]
      : []),
    {
      id: 'foreign-quarters',
      title: 'A foreign filer’s quarters are not checked',
      reason:
        'Nebius files its quarterly statements on 6-K, as exhibits SEC renders no statement for, so its check is annual, from the 20-F. Its raises in those quarters are read from the 6-K press releases.',
    },
    {
      id: 'private-markets',
      title: 'Most private rounds file nothing with the SEC',
      reason:
        'Crusoe and Lambda file Form D for their rounds, and those are here. OpenAI, Together AI, Verda, Mistral, DeepSeek and Moonshot AI file none under their own names, and a foreign filer’s home-market deals file nothing either. The labs’ rounds as the press reported them are in reported_rounds, checked against a lab’s own filed sales where it files any.',
    },
    {
      id: 'campus-vehicles',
      title: 'Only the campus vehicles a filing names are read',
      reason:
        'A campus vehicle’s notes are read from the fund reports that hold them, once another company’s filing names the vehicle and its tenant. A vehicle no filing names, and a vehicle’s bank loans, which funds rarely hold, are not here.',
    },
  ]

  const held = vehicles.flatMap((v) => v.notes.flatMap((n) => n.marks.flatMap((m) => m.holdings)))
  const newest = [...raises, ...notes, ...lines, ...atm, ...notices, ...held].reduce<string | null>(
    (at, r) => (at === null || r.fetched_at > at ? r.fetched_at : at),
    null,
  )
  return {
    as_of: newest,
    since: RAISES_SINCE,
    issuers,
    private: privateRaisers,
    vehicles,
    reported_rounds: reported.rounds,
    unread: unreadList,
    gaps,
    caveat: RAISES_CAVEAT,
  }
}
