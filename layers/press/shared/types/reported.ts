import type { LabId, Prov, Stamp } from '../../../core/shared/types/common'

export type ReportedMetric =
  | 'revenue_run_rate'
  | 'revenue'
  | 'valuation'
  | 'funding'
  | 'funding_total'
export type ReportedBasis = 'reported' | 'sought' | 'projected'

/** What a revenue figure covers. A run rate is a month or week of revenue scaled to a year. */
export type RevenuePeriodKind = 'month' | 'quarter' | 'half' | 'nine-month' | 'annual' | 'run-rate'

/** One figure one headline states, at its earliest copy. */
export interface ReportedHeadline extends Prov {
  lab: LabId
  metric: ReportedMetric
  basis: ReportedBasis
  currency: 'USD' | 'EUR'
  amount: number
  /** The amount as the headline writes it. */
  amount_text: string
  /** The period the headline names (2028, 2026-Q3), or null: as of the report. */
  period: string | null
  title: string
  outlet: string
  /** The earliest copy of the headline. Also `source_url`. */
  url: string
  /** When GDELT first read the headline (its quarter hour, UTC). */
  published_at: string
  /** Outlets that ran the same headline. */
  outlets: number
}

/** The reported figures of one quarter, by when they were reported. */
export interface ReportedQuarter {
  quarter: string
  median: number
  /** The lowest and highest report within a quarter to four times the median. */
  low: number
  high: number
  /** Distinct headlines. */
  reports: number
  /** Reports left out of low to high: under a quarter of the median or over four times it. */
  outside: number
}

/** The reports in the days up to a series' newest one. */
export interface ReportedRecent {
  /** RECENT_DAYS before `to`. */
  from: string
  /** The newest report's published_at. */
  to: string
  median: number
  /** The lowest and highest report within a quarter to four times the median. */
  low: number
  high: number
  /** Distinct headlines. */
  reports: number
  /** Reports left out of low to high: under a quarter of the median or over four times it. */
  outside: number
}

/**
 * One lab's figures for one metric, currency and kind of period, basis `reported` only.
 * Revenue is split by the period its headlines name: a quarter's revenue and a
 * half-year's never share a median.
 */
export interface ReportedSeries {
  lab: LabId
  metric: ReportedMetric
  currency: 'USD' | 'EUR'
  /** For revenue, the kind of period its reports cover, or null when they don't say. Null for every other metric. */
  period_kind: RevenuePeriodKind | null
  /** The median of the reports in the RECENT_DAYS up to the newest. Null for revenue whose period isn't stated. */
  recent: ReportedRecent | null
  /** The newest report, from any outlet. */
  latest: ReportedHeadline
  /** Every report in the series. */
  reports: number
  /** Newest first. Empty for revenue whose period isn't stated. */
  quarters: ReportedQuarter[]
}

/**
 * The preferred-stock sale a lab's own registration filing states that a reported round was
 * checked against (scoreRounds in layers/press/server/utils/terminal-reported-rounds.ts).
 * confirmed: the round's median is within the ground truth's tolerance of the filed amount.
 * differs: it is further off. restated: first reported on or after the day a filing first
 * stated the sale, so the press repeated it and it isn't scored.
 */
export interface ReportedRoundFiled {
  state: 'confirmed' | 'differs' | 'restated'
  /** (reported − filed) / filed, in percent. */
  error_pct: number
  /** Days from the round's first report to the day a filing first stated the sale. */
  lead_days: number
  /** The series the filing names: G-1, G-2. */
  series: string[]
  /** The months the filing dates the sale to. */
  start: string
  end: string
  /** USD, as the filing states it. */
  amount: number
  approximate: boolean
  /** The sentence it was read from, verbatim. */
  statement: string
  accession_no: string
  form: string
  /** The newest filing that states it, which the sentence is from. */
  filed: string
  first_filed: string
  filing_url: string
  source_url: string
  fetched_at: string
}

/**
 * One funding round as the press reported it: the headlines that state a round of about the
 * same size for one lab within a few weeks of each other, grouped (roundsOf in
 * layers/press/server/utils/terminal-reported-rounds.ts). A private lab files nothing, so only
 * a lab whose own registration filing states its preferred-stock sales has a round checked.
 */
export interface ReportedRound {
  lab: LabId
  currency: 'USD' | 'EUR'
  /** The median of the amounts its headlines state. */
  amount: number
  low: number
  high: number
  /** Distinct headlines. */
  reports: number
  /** When GDELT first read its earliest and its newest headline. */
  first_reported: string
  last_reported: string
  /** The earliest headline that put a round of this size in talks or planned, up to TALKS_DAYS before; null when none did. */
  in_talks_from: string | null
  /** The median valuation the same headlines state, or null when none states one. */
  valuation: number | null
  /** True only when `filed` is confirmed. */
  confirmed: boolean
  /** The filed sale it was checked against, or null: no filing we read states one near it. */
  filed: ReportedRoundFiled | null
  first: ReportedHeadline
  latest: ReportedHeadline
}

export interface ReportedData extends Stamp {
  series: ReportedSeries[]
  /** Funding rounds the press reported, newest first: reported, unconfirmed. */
  rounds: ReportedRound[]
  /** Every basis, newest first. */
  recent: ReportedHeadline[]
  coverage: {
    /** The first quarter hour read for figures. */
    from: string
    /** GDELT files read for figures, and files still waiting to be. */
    files_read: number
    files_waiting: number
    /** Headlines kept that the judge hasn't read yet. */
    unread: number
  }
}
