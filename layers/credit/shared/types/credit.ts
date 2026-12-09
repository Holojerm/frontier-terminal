import type { ReportedRound } from '../../../press/shared/types/reported'
import type { RaiseInstrument } from '../utils/credit-raises'

// /api/credit and get_credit: what the market charged the companies behind the AI build
// for new debt, from their own SEC filings (layers/credit/server/utils/terminal-credit.ts).

export interface CreditTranche {
  label: string
  currency: string
  principal: number | null
  maturity: string
  tenor_years: number
  coupon: number | null
  rate_type: string
  spread_bp: number | null
  /** stated: the term sheet prints it; derived: an 8-K note's coupon less the Treasury par yield. */
  spread_basis: string | null
  benchmark: string | null
  yield: number | null
  check: string
  cusip: string | null
  quote: string
}

export interface CreditDeal {
  offering_id: string
  trade_date: string
  form: string
  /** term-sheet | pricing-release */
  basis: string
  accession_no: string
  moodys: string | null
  sp: string | null
  fitch: string | null
  /** Outlooks as printed, by agency. */
  outlooks: { moodys: string | null; sp: string | null; fitch: string | null }
  /** The composite of the printed ratings on S&P's scale (the middle of three, the lower of two). */
  composite: string | null
  grade: 'investment grade' | 'high yield' | null
  /** The deal's spread at 5 and 10 years, from its own tranches; null where it has none near. */
  spread_5y: number | null
  spread_10y: number | null
  /** Where the 5-year spread sits against the market median for the deal's rating bucket that day. */
  market_5y: number | null
  principal_usd: number | null
  tranches: CreditTranche[]
  /** The campus a campus builder's notes fund, where its release names one (campus-debt.ts). */
  campus: CreditCampus | null
  source_url: string
  fetched_at: string
}

export interface CreditIssuerView {
  ticker: string
  name: string
  role: string
  filings: 'term-sheet' | 'pricing-release'
  deals: CreditDeal[]
  /**
   * The newest deal with a spread over Treasuries at 5 or 10 years (offering_id): what the
   * company's row reads. A newer deal in another currency, or floating-rate only, has none.
   * Null when no deal has one.
   */
  latest_priced: string | null
  /** The newest deal's 5-year and 10-year spread less the deal before it's, where both have one. */
  change_5y: number | null
  change_10y: number | null
}

export interface CreditMarketPoint {
  month: string
  median_bp: number
  deals: number
}

export interface CreditMarketSeries {
  bucket: string
  label: string
  tenor: number
  points: CreditMarketPoint[]
}

export interface CreditGap {
  id: string
  title: string
  reason: string
}

export interface CreditData {
  as_of: string | null
  issuers: CreditIssuerView[]
  /** Every issuer's term sheets, the median spread a month by rating bucket and tenor. */
  market: CreditMarketSeries[]
  /** How far the sweep has read: months searched and deals held. */
  coverage: { months: number; oldest_month: string | null; deals: number }
  gaps: CreditGap[]
  caveat: string
}

// /api/credit/obligations and get_off_balance_obligations: what the same companies have
// signed for but keep off their balance sheets, from their 10-Qs, 10-Ks and 20-Fs
// (layers/credit/server/utils/terminal-obligations.ts).

export type ObligationKind =
  | 'lease-not-commenced'
  | 'lease-for-others'
  | 'guarantee'
  | 'residual-value-guarantee'
  | 'credit-backstop'
  | 'vie-exposure'

/** One figure as the filing states it. */
export interface ObligationFigure {
  value: number
  /** The XBRL concept as tagged; null for a figure stated only in words. */
  concept: string | null
  /** `axis=member` pairs as tagged; '' for none. */
  dims: string
  quote: string
}

/** A date's figures for one kind, from the first filing that stated them. */
export interface ObligationPoint {
  as_of: string
  /** The largest figure the filing states for the date. Never a sum of figures. */
  value: number
  /** The date is after the end of the period the filing reports (a subsequent event). */
  after_period: boolean
  accession_no: string
  form: string
  filed: string
  source_url: string
  fetched_at: string
}

export interface ObligationSeries {
  kind: ObligationKind
  label: string
  /** The newest date inside a filing's period, with every figure stated for it. */
  latest: ObligationPoint & { figures: ObligationFigure[] }
  /** Every date, oldest first, the latest among them. */
  history: ObligationPoint[]
}

export interface ObligationIssuer {
  ticker: string
  name: string
  role: string
  /** 10-Qs, 10-Ks and 20-Fs read since 2024, and those still to read. */
  filings_read: number
  filings_pending: number
  series: ObligationSeries[]
}

export interface ObligationsData {
  as_of: string | null
  issuers: ObligationIssuer[]
  gaps: CreditGap[]
  caveat: string
}

// /api/credit/raises and get_capital_raises: the money the same companies raised since 2024,
// read from the filings the SEC requires (layers/credit/server/utils/terminal-raises.ts).

/** A raise: notes, notes that convert, preferred, shares, a program or a loan. */
export interface RaiseView {
  /** Straight notes are `notes`; the rest as parse/raises.ts names them. */
  instrument: 'notes' | RaiseInstrument
  /** debt | hybrid | equity */
  class: 'debt' | 'hybrid' | 'equity'
  /** The newest event of the series: priced, closed, signed (a loan, or a private sale agreed) or program. */
  event: 'priced' | 'closed' | 'signed' | 'program'
  date: string
  /** When the series priced and closed, where a filing says so. */
  priced_on: string | null
  closed_on: string | null
  currency: string
  amount: number | null
  /** principal, gross-proceeds, commitment (a loan's, not drawn) or program-size (most it may sell). */
  amount_basis: 'principal' | 'gross-proceeds' | 'commitment' | 'program-size'
  shares: number | null
  price: number | null
  reference_price: number | null
  reference_date: string | null
  coupon: number | null
  maturity: string | null
  conversion_price: number | null
  conversion_premium_pct: number | null
  warrants: number | null
  warrant_strike: number | null
  warrant_expiry: string | null
  label: string
  quote: string
  accession_no: string
  form: string
  source_url: string
  fetched_at: string
  /**
   * Every filing that states this raise, oldest first: a pricing and its closing, a private
   * sale agreed and then closed, the same loan in two reports. The raise counts once.
   */
  filings: RaiseFiling[]
}

/** One filing of a raise, and the step it states. */
export interface RaiseFiling {
  event: 'priced' | 'closed' | 'signed' | 'program'
  date: string
  accession_no: string
  form: string
  source_url: string
}

/** A filing that reports a raise in a shape the reader doesn't know: a gap, not a guess. */
export interface UnreadRaiseFiling {
  ticker: string
  form: string
  filed: string
  accession_no: string
  detail: string | null
  source_url: string
}

/** Shares a 10-Q, 10-K or 20-F says were sold under an at-the-market program in a period. */
export interface AtmSaleView {
  period_start: string
  period_end: string
  /** 3, 6, 9 or 12 where the filing says "N months ended"; null for another span. */
  months: number | null
  shares: number | null
  currency: string
  amount: number
  amount_basis: 'gross-proceeds' | 'net-proceeds'
  quote: string
  accession_no: string
  form: string
  source_url: string
  fetched_at: string
}

/** A financing inflow on a cash-flow statement, as filed. */
export interface FinancingLineView {
  element: string
  label: string
  /** debt | short-term | equity | partners */
  bucket: 'debt' | 'short-term' | 'equity' | 'partners'
  atm: boolean
  value: number
}

/**
 * One span of a cash-flow statement (a fiscal year, or the year to date) beside the raises
 * read for the same days. `filed` is what the company says it raised, by bucket, US dollars,
 * gross or net as it prints each line. `read` is what the raises read from 8-Ks, 6-Ks and
 * prospectus supplements add up to: debt is notes and convertibles sold (principal), equity
 * is shares and preferred sold (gross) plus at-the-market sales the periodic reports state
 * for exactly this span. Loans signed are commitments, so they stand apart, and so do
 * commercial paper and money from partners in subsidiaries, which no raise filing reports.
 */
export interface FinancingSpan {
  period_start: string
  period_end: string
  months: number
  form: string
  accession_no: string
  filed: { debt: number; short_term: number; equity: number; atm: number; partners: number }
  read: { debt: number; equity: number; atm_sales: number; loans_signed: number; non_usd: number }
  /**
   * filed debt + equity, less read debt + equity: borrowing and share sales no raise read
   * explains, or below zero, raises read that the statement does not show.
   */
  unexplained: number
  /**
   * short: unexplained over the larger of $250 million and a fifth of what was filed. over:
   * the raises read exceed what was filed by as much, a raise counted twice or misread.
   */
  flag: 'short' | 'over' | null
  /** flag is set. */
  flagged: boolean
  lines: FinancingLineView[]
  source_url: string
  fetched_at: string
}

export interface RaiseIssuer {
  ticker: string
  name: string
  role: string
  /** USD only: what was sold (principal and gross proceeds), loans signed, and program caps. */
  totals: { raised_usd: number; committed_usd: number; programs_usd: number }
  /** Filings found since 2024 and how many are read, ruled out, unread or still to read. */
  filings: { read: number; not_a_raise: number; unread: number; pending: number }
  raises: RaiseView[]
  /** Sales under at-the-market programs as the periodic reports state them, newest first. */
  atm_sales: AtmSaleView[]
  /** The cash-flow check: each fiscal year since 2024 and the latest year to date, newest first. */
  financing: FinancingSpan[]
  /** 10-Qs, 10-Ks and 20-Fs found, and how many are read or still to read. */
  periodic: { read: number; none: number; pending: number }
}

/**
 * A round a private company sold without registering it, as its newest Form D notice states
 * it: what it offered (null when indefinite), what it had sold, to how many investors.
 */
export interface PrivateOffering {
  offering_key: string
  form: string
  filed: string
  /** How many notices (the first and its amendments) state this offering. */
  notices: number
  first_sale: string | null
  securities: string[]
  exemptions: string[]
  total_offering: number | null
  amount_sold: number
  remaining: number | null
  investors: number | null
  clarification: string | null
  accession_no: string
  source_url: string
  fetched_at: string
}

export interface PrivateRaiser {
  entity_id: string
  name: string
  cik: string
  /** USD: the amount sold in each offering whose first sale was since 2024, summed. */
  sold_usd: number
  offerings: PrivateOffering[]
  notices: { read: number; pending: number }
}

/** A filing that names a campus vehicle, its campus, its tenant or a guarantee, quoted. */
export interface SpvTie {
  /**
   * What the passage establishes. issuer: the vehicle and the campus it funds. tenant: who
   * leases or uses the campus. support: a guarantee the tenant gave, for what its quote says.
   */
  role: 'issuer' | 'tenant' | 'support'
  filer: string
  form: string
  /** The filing's words, verbatim. */
  quote: string
  accession_no: string
  source_url: string
  fetched_at: string
}

/** One fund's holding of a vehicle's note at a period's end, as its N-PORT report states it. */
export interface SpvHoldingView {
  filer: string
  series: string | null
  /** Principal held, in the note's currency. */
  principal: number
  /** The fund's fair value over the principal, in percent. */
  price: number | null
  fair_value_level: number | null
  accession_no: string
  source_url: string
  fetched_at: string
}

/** What the funds read marked a note at for one period's end. */
export interface SpvMark {
  period: string
  /** The median of the funds' prices, in percent of principal. */
  price: number
  low: number
  high: number
  /** Funds read that held the note at the period's end. */
  funds: number
  /** Their principal held, summed: a floor on what registered funds hold, not the issue size. */
  principal_held: number
  holdings: SpvHoldingView[]
}

/** One note of a campus vehicle: its terms as its holders state them, and their marks. */
export interface SpvNote {
  cusip: string
  title: string
  currency: string
  coupon: number | null
  maturity: string | null
  /** Newest period first. */
  marks: SpvMark[]
}

/**
 * A campus vehicle that sold its own notes to fund a campus a tracked company leases. Its
 * issuer files nothing: the ties are other companies' filings that name it, and the notes are
 * read from the fund reports that hold them.
 */
export interface SpvVehicleView {
  id: string
  /**
   * True for a vehicle the judge found in a filing and the Worker published: every tie's quote
   * checked against the stored filing, and its notes matched by name in a fund's report. False
   * for one read by hand.
   */
  found: boolean
  issuer: string
  tenant: string
  tenant_ticker: string
  campus: string
  /** Epoch AI's names for the campus (/api/datacenters). */
  sites: string[]
  ties: SpvTie[]
  notes: SpvNote[]
  /** Fund reports found and how many are read, hold none of its notes, failed or wait. */
  reports: { read: number; none: number; failed: number; pending: number }
}

export interface RaisesData {
  as_of: string | null
  since: string
  issuers: RaiseIssuer[]
  /** The private companies that file Form D, with each round they reported. */
  private: PrivateRaiser[]
  /** The campus vehicles whose notes no tracked company files, read from their holders' reports. */
  vehicles: SpvVehicleView[]
  /**
   * The labs' funding rounds as the press reported them (/api/reported rounds), each checked
   * against a lab's own filed preferred-stock sales where it files any. Beside the filed raises,
   * never added to them.
   */
  reported_rounds: ReportedRound[]
  unread: UnreadRaiseFiling[]
  gaps: CreditGap[]
  caveat: string
}
