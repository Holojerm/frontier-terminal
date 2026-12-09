// The N-PORT-P reports an EDGAR full-text search answer lists: what the campus-vehicle reader
// (spv-reads.ts) and the finder's note search (spv-find.ts) both read. Pure.

export interface NportHit {
  accession_no: string
  cik: string
  filer: string
  period: string
  filed: string
}

interface SearchBody {
  hits?: {
    hits?: {
      _source?: {
        adsh?: string
        ciks?: string[]
        display_names?: string[]
        period_ending?: string
        file_date?: string
        form?: string
      }
    }[]
  }
}

/** The N-PORT-P reports a search answer lists, once each. Throws unless it is a search answer. */
export function nportHits(body: string): NportHit[] {
  const parsed = JSON.parse(body) as SearchBody
  if (!parsed.hits || !Array.isArray(parsed.hits.hits))
    throw new Error('not a full-text search answer')
  const out = new Map<string, NportHit>()
  for (const h of parsed.hits.hits) {
    const s = h._source
    if (!s?.adsh || !s.ciks?.[0] || !s.period_ending || !s.file_date) continue
    if (s.form !== 'NPORT-P') continue
    out.set(s.adsh, {
      accession_no: s.adsh,
      cik: String(Number(s.ciks[0])),
      filer: (s.display_names?.[0] ?? '')
        .replace(/\s*\(CIK \d+\)\s*$/, '')
        .replace(/\s+/g, ' ')
        .trim(),
      period: s.period_ending,
      filed: s.file_date,
    })
  }
  return [...out.values()]
}
