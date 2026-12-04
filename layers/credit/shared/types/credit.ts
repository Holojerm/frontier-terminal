// /api/credit and get_credit: what the market charged the companies behind the AI build
// for new debt, from their own SEC filings (layers/credit/server/utils/terminal-credit.ts).

import type { CreditCampus } from './campus-debt'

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
