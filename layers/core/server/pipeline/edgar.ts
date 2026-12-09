// The EDGAR submissions feed (data.sec.gov/submissions/CIK##########.json) and the archive paths
// its rows point at, read one way by every lane that lists a filer's filings.

export interface FeedRow {
  form: string
  accession_no: string
  filed: string
  /** The period the filing reports on, when the feed gives one. */
  report_date: string | null
  /** acceptanceDateTime as the feed prints it, when it does. */
  accepted: string | null
  /** The primary document's file name, or ''. */
  primary: string
  /** An 8-K's item numbers, comma-separated, or ''. */
  items: string
}

interface FeedColumns {
  form: string[]
  accessionNumber: string[]
  filingDate: string[]
  reportDate?: string[]
  acceptanceDateTime?: string[]
  primaryDocument?: string[]
  items?: string[]
}

export const submissionsUrl = (cik: string | number): string =>
  `https://data.sec.gov/submissions/CIK${String(cik).padStart(10, '0')}.json`

/** A filing's folder in the EDGAR archive (with its trailing slash), or `file` in it. */
export const archiveUrl = (cik: string | number, accession: string, file = ''): string =>
  `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession.replace(/-/g, '')}/${file}`

/**
 * The feed's `recent` columns as rows, in EDGAR's order (newest first). Throws unless the body is
 * a submissions feed, and, given a `cik`, the feed of that filer.
 */
export function feedRows(body: string, cik: string | number | null): FeedRow[] {
  const doc = JSON.parse(body) as { cik?: string; filings?: { recent?: FeedColumns } }
  const r = doc.filings?.recent
  if (!r) throw new Error('not an EDGAR submissions feed')
  if (cik !== null && Number(doc.cik) !== Number(cik)) {
    throw new Error(`submissions feed is for CIK ${doc.cik}`)
  }
  return columnRows(r)
}

/** An older page of a feed (filings.files), whose columns stand at its top level. */
export function pageRows(body: string): FeedRow[] {
  const r = JSON.parse(body) as Partial<FeedColumns>
  if (!Array.isArray(r.form) || !Array.isArray(r.accessionNumber) || !Array.isArray(r.filingDate)) {
    throw new Error('not an EDGAR submissions page')
  }
  return columnRows(r as FeedColumns)
}

export interface FeedPage {
  /** The page's file name, fetched from data.sec.gov/submissions/. */
  name: string
  filing_from: string
  filing_to: string
}

/** The older pages a feed lists, each covering the filings between two dates. */
export function feedPages(body: string): FeedPage[] {
  const doc = JSON.parse(body) as {
    filings?: { files?: { name?: string; filingFrom?: string; filingTo?: string }[] }
  }
  return (doc.filings?.files ?? []).flatMap((f) =>
    f.name && f.filingFrom && f.filingTo
      ? [{ name: f.name, filing_from: f.filingFrom, filing_to: f.filingTo }]
      : [],
  )
}

export const feedPageUrl = (name: string): string => `https://data.sec.gov/submissions/${name}`

function columnRows(r: FeedColumns): FeedRow[] {
  return r.form.map((form, i) => ({
    form,
    accession_no: r.accessionNumber[i]!,
    filed: r.filingDate[i]!,
    report_date: r.reportDate?.[i] || null,
    accepted: r.acceptanceDateTime?.[i] || null,
    primary: r.primaryDocument?.[i] ?? '',
    items: r.items?.[i] ?? '',
  }))
}

/** Sort comparator: the latest filing date first. */
export const byFiledDesc = (a: { filed: string }, b: { filed: string }): number =>
  a.filed < b.filed ? 1 : a.filed > b.filed ? -1 : 0
