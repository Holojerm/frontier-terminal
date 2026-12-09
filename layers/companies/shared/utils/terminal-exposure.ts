// The hyperscaler exposure payload (GET /api/exposure, /exposure, get_exposure),
// shared so the page and the server agree on one shape.

import type { Prov } from '../../../core/shared/types/common'

export type ExposureGroup = 'capex' | 'rpo' | 'openai' | 'anthropic'

export type ExposureTicker = 'MSFT' | 'GOOGL' | 'AMZN' | 'META' | 'ORCL'

/** One filing a value was read from. */
export interface ExposureFiling {
  accession_no: string
  form: string
  filed: string
  /** EDGAR's filing index for the accession. */
  filing_url: string
}

/** One quarter (a flow) or one balance date, as the newest filing reported it. */
export interface ExposurePoint extends ExposureFiling, Prov {
  /** Null for a balance. */
  start: string | null
  end: string
  value: number
  /**
   * True when the quarter is a year-to-date figure less the one before it
   * (a 10-Q's six months less its three, a 10-K's year less nine months).
   * `less` names the figure taken away.
   */
  derived: boolean
  less: (ExposureFiling & { start: string | null; end: string; value: number }) | null
  /**
   * A flow's length in months: 3 for a quarter. Longer where the filer tags
   * no quarter for that end (a nine-month figure). Null for a balance.
   */
  months: number | null
  /** A figure read from the filing's words (series basis text): the sentence that states it. */
  quote?: string
  /** Text figures: 'approximately' or 'primarily' when the filing qualifies it. */
  qualifier?: string | null
}

/** A value a later filing replaced with a different one. */
export interface ExposureSuperseded extends ExposureFiling, Prov {
  start: string | null
  end: string
  value: number
  /** The accession whose value replaced it. */
  replaced_by: string
}

export interface ExposureSeries {
  id: string
  ticker: ExposureTicker
  /** The filer's name, e.g. Microsoft. Every series is the filer's number. */
  filer: string
  group: ExposureGroup
  /** Series drawn on one chart share a chart id. */
  chart: string
  label: string
  /** The XBRL concept and the context's dimensions ('' for none) the series reads; text:<metric> for a text series. */
  concept: string
  dims: string
  /** flow: per quarter. balance: at each period end. */
  kind: 'flow' | 'balance'
  unit: string
  note: string | null
  /** Set on a series read from the filings' words where the filer tags nothing. */
  basis?: 'text'
  /** Oldest first. */
  points: ExposurePoint[]
  superseded: ExposureSuperseded[]
}

export interface ExposureFilerView {
  ticker: ExposureTicker
  name: string
  cik: string
  /** The company-facts document the non-dimensional series come from. */
  source_url: string
  /** True when each 10-Q/10-K's own instance is read too (dimensional facts). */
  instances: boolean
  fiscal_year_end: string
  caveat: string | null
  /** The newest read of either document, or null before the first. */
  last_read_at: string | null
  /** Accessions whose instance was read. */
  instances_read: number
}

/** A figure an analyst would look for that the filings don't tag. */
export interface ExposureGap {
  id: string
  group: ExposureGroup
  ticker: ExposureTicker
  title: string
  reason: string
}

export interface ExposureData {
  as_of: string | null
  computed_at: string
  /** How a point-in-time request is answered. */
  rule: string
  filers: ExposureFilerView[]
  series: ExposureSeries[]
  gaps: ExposureGap[]
}

const localName = (concept: string) => concept.slice(concept.indexOf(':') + 1)
const sameFigure = (a: ExposureSeries, b: ExposureSeries) => {
  const x = localName(a.concept)
  const y = localName(b.concept)
  return a.unit === b.unit && (x.endsWith(y) || y.endsWith(x))
}

/**
 * A figure the filer gave for a date after its period end, once a series in `all` states the
 * same line for the same or a newer date (Microsoft's 27% at Oct 28, 2025 once its 24% at
 * Sep 30, 2026 is filed). Every "newest value per line" leaves it out: /exposure, the lab page,
 * the tear sheet and /dependencies.
 */
export function overtaken(s: ExposureSeries, all: readonly ExposureSeries[]): boolean {
  if (!s.dims.includes('SubsequentEvent')) return false
  // A series with no point is overtaken by any that states the line.
  const newest = (x: ExposureSeries) => x.points.at(-1)?.end
  const end = newest(s)
  const reaches = (o: ExposureSeries) => {
    const other = newest(o)
    return end === undefined || (other !== undefined && other >= end)
  }
  return all.some(
    (o) =>
      o !== s &&
      o.group === s.group &&
      o.ticker === s.ticker &&
      !o.dims.includes('SubsequentEvent') &&
      sameFigure(o, s) &&
      reaches(o),
  )
}
