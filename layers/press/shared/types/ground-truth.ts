import type { LabId, Prov, Stamp } from '../../../core/shared/types/common'
import type { ReportedHeadline, ReportedMetric, ReportedRound, RevenuePeriodKind } from './reported'
import type { TrackRecordTally } from './track-record'
import type { GroundTruthGuidanceData } from '../../../companies/shared/types/guidance'

/**
 * Only a report that names its period is scored, since only it can miss.
 * matched: within the tolerance of the figure a later filing printed for its period.
 * missed: further off than the tolerance.
 * near: names no period, and lands within the tolerance of a figure not yet
 * filed. The amount chose the figure, so the report could not have missed: it is
 * shown and never scored.
 * restated: published on or after the day the figure was filed, so not scored.
 * open: no filing has printed a figure it can be checked against.
 * mismatch: the headline names one kind of period (a quarter) and the nearest
 * filed figure covers another (a half-year), so the two aren't compared.
 */
export type GroundTruthState = 'matched' | 'missed' | 'near' | 'restated' | 'open' | 'mismatch'

/** A filed revenue figure for one period, at the filing that first printed it. */
export interface GroundTruthFiled extends Prov {
  start: string
  end: string
  days: number
  /** 2025, Q3 2026, First half of 2026. */
  label: string
  val: number
  /** The filing date of the first filing that printed it: the day it became public. */
  first_filed: string
  form: string
  accession_no: string
  filing_url: string
  unaudited: boolean
  /** The two filed periods a figure no filing prints was subtracted from: the longer, then the shorter. */
  derived_from: { start: string; end: string; val: number; filing_url: string }[] | null
}

/** One press headline's revenue figure, checked against the filings. */
export interface GroundTruthReport extends Prov {
  lab: LabId
  amount: number
  amount_text: string
  /** The period the headline names, or null. */
  period: string | null
  /** The kind of period the headline's figure covers, or null when it doesn't say. */
  period_kind: RevenuePeriodKind | null
  title: string
  outlet: string
  url: string
  /** When GDELT first read the headline (its quarter hour, UTC). */
  published_at: string
  /** When we stored it. After the filing for a headline read back from GDELT's archive. */
  found_at: string
  outlets: number
  state: GroundTruthState
  /**
   * stated: the headline named the period (a year, a quarter or half by number, nine
   * months), the year from its date when it names none. nearest: it named no period, so
   * the filed figure closest to its amount. Null when nothing was compared.
   */
  matched_by: 'stated' | 'nearest' | null
  /**
   * The filed period it was compared with. For an open report, the nearest one of
   * the same kind, shown and not scored. For a mismatch, the nearest of any kind,
   * shown and not compared.
   */
  filed_label: string | null
  filed_val: number | null
  /** (reported − filed) / filed, in percent. Null for a mismatch: a quarter isn't compared with a half-year. */
  error_pct: number | null
  /** Days from the report to the filing day. Null unless matched or missed. */
  lead_days: number | null
  /** Whether we had stored the headline before the filing day. Null unless matched or missed. */
  held_before_filing: boolean | null
}

/** One filed figure and every report scored against it. */
export interface GroundTruthResolution {
  lab: LabId
  filed: GroundTruthFiled
  /** Matched and missed reports, earliest first. */
  reports: GroundTruthReport[]
  /** Days from the earliest report to the filing day. */
  lead_days: number
  median: number
  low: number
  high: number
  /** The median report against the filed figure, in percent. */
  error_pct: number
  /** Reports we had stored before the filing day. */
  held: number
}

/** Reported figures nothing filed can score yet. */
export interface GroundTruthWaiting {
  lab: LabId
  metric: ReportedMetric
  currency: 'USD' | 'EUR'
  reports: number
  latest: ReportedHeadline
  /** no-filing: the lab hasn't filed. not-in-filings: we read no filed figure of this kind. */
  reason: 'no-filing' | 'not-in-filings'
}

export interface GroundTruthTally {
  /** Filed figures with at least one earlier report that named its period. */
  periods: number
  /** Reports scored: matched plus missed, all of them reports that named their period. */
  reports: number
  missed: number
  median_abs_error_pct: number | null
  /** Median over the filed figures of the earliest report's lead. */
  median_lead_days: number | null
  held: number
  restated: number
  open: number
  /** Reports whose period is another kind than the nearest filed figure's: never scored. */
  mismatched: number
  /** Reports that name no period and land within tolerance of a figure not yet filed: listed in near[], never scored. */
  near: number
}

// A deal size a headline states, against what the other company filed.

export type DealMetric = 'commitment' | 'investment' | 'financing' | 'commitment_total'

/**
 * no-filer: we read no filings from the other company.
 * not-filed: its filings state no figure for this.
 * different-measure: they state one that measures something else.
 * undated: a filing we read after the report states the figure, and an earlier one may have.
 */
export type DealUnsettledReason = 'no-filer' | 'not-filed' | 'different-measure' | 'undated'

/** A filed figure a deal report was compared with, at the filing that first printed it. */
export interface GroundTruthDealFiled extends Prov {
  /** The company whose filing printed it. */
  filer: string
  /** Null for a lab's own prospectus. */
  ticker: string | null
  label: string
  /** Q2 2026, or the balance date. */
  period: string
  value: number
  first_filed: string
  form: string
  accession_no: string
  filing_url: string
}

/** One press headline's deal size, checked against the filings. */
export interface GroundTruthDeal extends Prov {
  lab: LabId
  metric: DealMetric
  /** The other company as the headline names it. Null for a lab's total commitments. */
  counterparty: string | null
  currency: 'USD' | 'EUR'
  amount: number
  amount_text: string
  title: string
  outlet: string
  url: string
  published_at: string
  found_at: string
  outlets: number
  /**
   * unsettled: no filed figure measures what the headline states. near: no date ties
   * it to one filed figure, and it lands within tolerance of one its amount chose, so
   * it could not have missed and is never scored. The rest as for revenue.
   */
  state: Exclude<GroundTruthState, 'mismatch'> | 'unsettled'
  reason: DealUnsettledReason | null
  /** Why no filed figure settles it. Null unless unsettled. */
  why: string | null
  /** The filed figure it was compared with. Null when open or unsettled. */
  filed: GroundTruthDealFiled | null
  /** (reported − filed) / filed, in percent. */
  error_pct: number | null
  lead_days: number | null
  held_before_filing: boolean | null
}

/** A filed figure the deal check reads, and whether a headline's deal size can be scored against it. */
export interface GroundTruthDealMeasure {
  lab: LabId
  filer: string
  metric: DealMetric
  label: string
  /** added: the amount added in one quarter. total: a balance. Null when it isn't comparable. */
  compares: 'added' | 'total' | null
  /** Why it isn't comparable. Null when it is. */
  why: string | null
  /**
   * A total the filer's own words say last changed before `day`: its first
   * balance settles reports from `day` on, with the sentence and the filing.
   */
  stood_from: { day: string; quote: string; source_url: string } | null
}

export interface GroundTruthDealTally {
  /** Deal reports the judge labeled as fact, in dollars or euros. */
  reports: number
  /** Matched plus missed. */
  scored: number
  /** The filed figures the scored reports were checked against: one per deal. */
  deals: number
  missed: number
  restated: number
  /** The filed figures the restated reports repeat: one per deal, as `deals`. */
  restated_deals: number
  open: number
  unsettled: number
  /** Within tolerance of a figure only its amount tied it to: never scored. */
  near: number
  held: number
  median_abs_error_pct: number | null
}

export interface GroundTruthDeals {
  /** Newest first. */
  reports: GroundTruthDeal[]
  tally: GroundTruthDealTally
  measures: GroundTruthDealMeasure[]
  /** Stored headlines with a deal word that the judge hasn't read for deals yet. */
  unread: number
  /** When the first deal was labeled, or null: none has been. */
  first_labeled_at: string | null
}

/** The press's funding rounds against the preferred-stock sales a lab's own filing states. */
export interface GroundTruthRoundTally {
  /** Rounds the press reported, any currency, for every lab in view. */
  rounds: number
  /** Rounds a filed sale was found for: confirmed, differs and restated. */
  checked: number
  confirmed: number
  differs: number
  restated: number
  /** Rounds of labs that file no registration statement: nothing can check them. */
  unfiled: number
  /** Over confirmed and differs. */
  median_abs_error_pct: number | null
}

export interface GroundTruthRounds {
  /** Rounds with a filed sale, newest first. */
  checked: ReportedRound[]
  tally: GroundTruthRoundTally
}

export interface GroundTruthData extends Stamp {
  /** A report that names its period hits within this many percent of the figure filed for it. */
  tolerance_pct: number
  /** Press reports of a deal's size against the figure the other company filed. */
  deals: GroundTruthDeals
  /** Capex guidance from earnings releases against the capex filed for the year. */
  guidance: GroundTruthGuidanceData
  /** Funding rounds the press reported against the sales a lab's own filing states. */
  rounds: GroundTruthRounds
  /** Newest filing first. */
  resolutions: GroundTruthResolution[]
  /** Unscored revenue reports for labs that have filed (open and mismatch), newest first. */
  open: GroundTruthReport[]
  /** Reports that name no period and land near a figure not yet filed, newest first: shown, never scored. */
  near: GroundTruthReport[]
  waiting: GroundTruthWaiting[]
  tally: GroundTruthTally
  /** The first headline we stored, or null: reports published before it were read back. */
  first_stored_at: string | null
  /** The alert track record's totals (/api/track-record has every row). */
  alerts: {
    from: string
    window_days: number
    rated: number
    window_open: number
    press: TrackRecordTally
    newsroom: TrackRecordTally
  }
}

/** One period a company has not filed yet, as the press reports that name it give it. */
export interface PressEarlyPeriod {
  /** 'Q3 2026' */
  label: string
  start: string
  end: string
  reports: number
  /** USD. */
  median: number
  low: number
  high: number
  /** The median against the same period a year earlier, where that one is filed. */
  implied_growth: number | null
  base: { label: string; value: number; filing_url: string } | null
  /** The newest of the reports. */
  latest: {
    title: string
    outlet: string
    url: string
    published_at: string
    source_url: string
    fetched_at: string
  }
}

/**
 * What the press says about revenue the company has not filed yet, shown
 * beside a claim that reads filed revenue. Unconfirmed: it never enters a
 * reading and never sets a status. Only a filing does.
 */
export interface PressEarlyRead {
  /** Newest period first. Empty when no report names a period that isn't filed. */
  periods: PressEarlyPeriod[]
  /** Reports that match no filed figure and name no period, so they can't be tied to one. */
  unplaced: number
  /** How this company's press reports did against the filings that later settled them. */
  record: {
    periods: number
    reports: number
    median_abs_error_pct: number | null
    median_lead_days: number | null
  }
}
