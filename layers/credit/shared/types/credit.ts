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
