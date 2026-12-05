// The payload of /api/token-claims (layers/companies/server/utils/terminal-token-claims.ts).

export type TokenPer = 'minute' | 'day' | 'week' | 'month' | 'quarter' | 'year' | 'to_date'
export type TokenQualifier = 'exact' | 'about' | 'more_than' | 'nearly' | 'at_least'

export interface TokenClaimRow {
  id: string
  company: string
  ticker: string | null
  lab: LabId | null
  stated_on: string
  tokens: number
  per: TokenPer
  /** The figure spread over a day; null for a running total. */
  per_day: number | null
  qualifier: TokenQualifier
  /** What was counted, in the company's words (pages only). */
  scope: string | null
  /** At most 25 words of the sentence. */
  quote: string
  origin: 'call' | 'page'
  source_url: string
  fetched_at: string
}

export interface TokenClaimCompany {
  company: string
  lab: LabId | null
  claims: number
  /** The newest claim with a rate (not a running total), else the newest. */
  latest: TokenClaimRow
}

export interface TokenClaimsData extends Stamp {
  method: string
  caveat: string
  /** Newest statement first. */
  rows: TokenClaimRow[]
  /** One line per company, newest claim first. */
  companies: TokenClaimCompany[]
}
