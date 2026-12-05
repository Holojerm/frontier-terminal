// Anthropic's registration filings as /api/revenue served them on 2026-11-19:
// the S-1 of 2026-10-26 and the S-1/A of 2026-11-02. A test adds the filings
// after them that it needs.

export const CIK = '0002130357'
export const S1 = '0001628280-26-067168'
export const S1A = '0001628280-26-068676'

export interface Filing {
  filed: string
  form: string
  basis?: RevenuePeriod['basis']
}

export const REGISTRATION: Record<string, Filing> = {
  [S1]: { filed: '2026-10-26', form: 'S-1' },
  [S1A]: { filed: '2026-11-02', form: 'S-1/A' },
}

export const filingUrl = (a: string) =>
  `https://www.sec.gov/Archives/edgar/data/2130357/${a.replace(/-/g, '')}/`

/** A revenue row builder over `filings`, each read at `readAt` (HH:MM UTC) on its filing day. */
export function periodMaker(filings: Record<string, Filing>, readAt: string) {
  return (start: string, end: string, val: number, accession_no: string): RevenuePeriod => {
    const f = filings[accession_no]!
    return {
      entity_key: `revenue:${CIK}:Revenue:${accession_no}:${start}:${end}`,
      start,
      end,
      days: Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) + 1,
      fy: null,
      fp: null,
      form: f.form,
      filed: f.filed,
      accession_no,
      filing_url: filingUrl(accession_no),
      tag: 'Revenue',
      val,
      frame: null,
      basis: f.basis ?? 'prospectus',
      unaudited: !(start.endsWith('-01-01') && end.endsWith('-12-31')),
      source_url: `${filingUrl(accession_no)}doc.htm`,
      fetched_at: `${f.filed}T${readAt}:00.000Z`,
    }
  }
}
