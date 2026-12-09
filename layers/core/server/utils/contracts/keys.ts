import { createHash } from 'node:crypto'

// Stable keys per the boundary table's diff row: job ids, model slugs,
// accession numbers. A change event must be reproducible from two
// snapshots, so keys are pure functions of source-native identifiers.

export type Provider =
  | 'openai'
  | 'anthropic'
  | 'google'
  | 'xai'
  | 'meta'
  | 'mistral'
  | 'deepseek'
  | 'alibaba'
  | 'moonshot'
  | 'other'

export function jobKey(provider: Provider, jobId: string | number): string {
  return `job:${provider}:${jobId}`
}

// tier disambiguates multi-row SKUs (xAI long-context rows, Google
// standard/batch/flex/priority, promo windows).
export function modelKey(provider: Provider, slug: string, tier?: string | null): string {
  return tier ? `model:${provider}:${slug}:${tier}` : `model:${provider}:${slug}`
}

// One row per mapped matrix cell. The key is the cell, not the model: when
// a re-transcription moves a class to a new slug, the row diffs as 'modified'
// (old slug → new slug) rather than as a removal plus an addition.
export function recommendationKey(provider: Provider, klass: string): string {
  return `recommendation:${provider}:${klass}`
}

/** The accession number in an EDGAR archive URL, dashed, or null. */
export function accessionOf(url: string): string | null {
  const m = /\/Archives\/edgar\/data\/\d+\/(\d{10})(\d{2})(\d{6})\//.exec(url)
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null
}

export function filingKey(accessionNo: string): string {
  return `filing:${accessionNo}`
}

// One periodic report per filer and period: its status moves (due -> overdue ->
// filed) under the same key.
export function reportDeadlineKey(cik: string, form: string, periodEnd: string): string {
  return `report_deadline:${cik}:${form}:${periodEnd}`
}

export function documentKey(accessionNo: string): string {
  return `document:${accessionNo}`
}

export function offeringKey(accessionNo: string): string {
  return `offering:${accessionNo}`
}

// What else one registration filing prints. A statement is per period, like
// revenue: the same period in a later filing is a second row.
export function statementKey(cik: string, accessionNo: string, start: string, end: string): string {
  return `statement:${cik}:${accessionNo}:${start}:${end}`
}

export function commitmentKey(accessionNo: string, schedule: string, asOf: string | null): string {
  return `commitment:${accessionNo}:${schedule}:${asOf ?? 'undated'}`
}

export function concentrationKey(accessionNo: string, basis: string): string {
  return `concentration:${accessionNo}:${basis}`
}

export function sharesKey(accessionNo: string): string {
  return `shares:${accessionNo}`
}

export function equitySalesKey(accessionNo: string): string {
  return `equity_sales:${accessionNo}`
}

export function riskFactorsKey(accessionNo: string): string {
  return `risk_factors:${accessionNo}`
}

// Status-page incident ids are page-scoped (Statuspage ULIDs/short ids,
// Google Cloud's own ids), so the provider is part of the key.
export function incidentKey(provider: Provider, incidentId: string): string {
  return `incident:${provider}:${incidentId}`
}

// A disclosure entry is page-scoped (a report slug, a notice id), and a
// report and a notice could share a word, so both provider and kind key it.
export function disclosureKey(
  provider: Provider,
  kind: 'report' | 'notice',
  entryId: string,
): string {
  return `disclosure:${provider}:${kind}:${entryId}`
}

// The dates on one report's own page: one row per report.
export function disclosureTimelineKey(provider: Provider, entryId: string): string {
  return `disclosure_timeline:${provider}:${entryId}`
}

// One row per UTC day per model — the same (date, permaslug) fetched again
// diffs to nothing, so an overlapping window re-fetch is idempotent.
export function rankingKey(date: string, modelPermaslug: string): string {
  return `ranking:${date}:${modelPermaslug}`
}

// One resolved filer per lab: the row is rewritten if the resolution changes
// (it should not), never duplicated.
export function filerKey(provider: Provider): string {
  return `filer:${provider}`
}

// One XBRL fact: a filer's value for one tag over one period, as one filing
// reported it. The accession number is in the key because a 10-K restates the
// prior year's quarters: the same period from two filings is two observations,
// and a value that differs is a restatement the reader should see. A segment
// fact carries its member, so one filing's segment and consolidated values for
// a period are two rows; a consolidated key is unchanged.
export function revenueKey(
  cik: string,
  tag: string,
  accessionNo: string,
  start: string,
  end: string,
  segment?: string,
): string {
  const base = `revenue:${cik}:${tag}:${accessionNo}:${start}:${end}`
  return segment ? `${base}:${segment}` : base
}

// Canonical serialization backing contentHash. Exported so consumers
// (normalize) share this exact algorithm instead of carrying a copy:
// contentHash(JSON.parse(payload)) === content_hash must hold.
export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`)
    return `{${entries.join(',')}}`
  }
  return JSON.stringify(value)
}

// Content hash over a canonical serialization: key order never changes the
// hash, so diffs depend only on values.
export function contentHash(value: unknown): string {
  return createHash('sha256').update(stableStringify(value)).digest('hex')
}

export function contentHashOfText(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}
