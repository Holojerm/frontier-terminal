// EDGAR full-text search for the credit reader and the sweep: the search URLs, the hits
// this layer reads, every page of one search, and the pending rows they become.

import * as tables from '#server/db/schema'
import type { SourceFetcher } from '#layers/core/server/utils/pipeline-fetch'
import type { RawStore } from '#layers/core/server/utils/pipeline-raw'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { ISSUER_BY_CIK } from './issuers'

/** Where a first search starts. */
export const HISTORY_FROM = '2018-01-01'
/** EDGAR's full-text search answers 100 hits a page; a search reads at most this many pages. */
const MAX_PAGES = 10

export type DocKind = 'term-sheet' | 'pricing-release'
export type Scope = 'tracked' | 'sweep'

export interface CreditDoc {
  document_id: string
  accession_no: string
  cik: string
  filer: string
  form: string
  file_type: string
  filed: string
  url: string
}

interface SearchHit {
  _id?: string
  _source?: {
    ciks?: string[]
    display_names?: string[]
    form?: string
    file_type?: string
    file_date?: string
  }
}

/**
 * The documents in an EDGAR full-text search answer this reader reads: the main document
 * of a Form FWP, or an EX-99 exhibit of an 8-K or 6-K. The CIK kept is the first of the
 * filing's CIKs that `prefer` holds (a co-registrant's deal belongs to the tracked parent),
 * else the first.
 */
export function creditHits(
  body: string,
  kind: DocKind,
  prefer: (cik: string) => boolean = () => false,
): { docs: CreditDoc[]; total: number } {
  const doc = JSON.parse(body) as { hits?: { hits?: SearchHit[]; total?: { value?: number } } }
  if (!Array.isArray(doc.hits?.hits)) throw new Error('not an EDGAR full-text search answer')
  const docs: CreditDoc[] = []
  for (const h of doc.hits.hits) {
    const s = h._source
    const m = /^(\d{10}-\d{2}-\d{6}):([\w.-]+\.html?)$/i.exec(h._id ?? '')
    if (!m || !s || !/^\d{4}-\d{2}-\d{2}$/.test(s.file_date ?? '')) continue
    const form = s.form ?? ''
    const file_type = s.file_type ?? ''
    if (kind === 'term-sheet' && !(form === 'FWP' && file_type === 'FWP')) continue
    if (
      kind === 'pricing-release' &&
      !(['8-K', '6-K'].includes(form) && /^EX-99(\.\d+)?$/.test(file_type))
    ) {
      continue
    }
    const ciks = (s.ciks ?? []).filter((c) => /^\d+$/.test(c)).map((c) => String(Number(c)))
    const cik = ciks.find(prefer) ?? ciks[0]
    if (!cik) continue
    const i = (s.ciks ?? []).findIndex((c) => String(Number(c)) === cik)
    const [, accession_no, file] = m as unknown as [string, string, string]
    docs.push({
      document_id: h._id!,
      accession_no,
      cik,
      filer: s.display_names?.[i]?.trim() || s.display_names?.[0]?.trim() || `CIK ${cik}`,
      form,
      file_type,
      filed: s.file_date!,
      url: `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession_no.replace(/-/g, '')}/${file}`,
    })
  }
  return { docs, total: doc.hits.total?.value ?? docs.length }
}

/** "ORACLE CORP  (ORCL, ORCL-PD)  (CIK 0001341439)" → "ORACLE CORP". */
export const creditFilerName = (display: string): string =>
  display
    .replace(/\s*\(CIK \d+\)\s*$/, '')
    .replace(/\s*\([A-Z][A-Z0-9.,\s-]{0,40}\)\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim()

export const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/**
 * The phrases a pricing-release search asks for. A parent's own notes are priced in
 * "aggregate principal amount" of them; a campus subsidiary's release says it "has priced
 * a $… offering" of notes and never uses that phrase (TeraWulf's, Cipher's, Applied
 * Digital's, Galaxy's and Hut 8's secured notes).
 */
export const RELEASE_PHRASES = [
  '"aggregate principal amount" "notes due"',
  '"has priced" "notes due"',
] as const

export function searchUrl(
  kind: DocKind,
  ciks: readonly string[],
  startdt: string,
  enddt: string,
  from = 0,
  phrase: string = RELEASE_PHRASES[0],
): string {
  const q = kind === 'pricing-release' ? `&q=${encodeURIComponent(phrase)}` : ''
  const forms = kind === 'term-sheet' ? 'FWP' : '8-K,6-K'
  const page = from ? `&from=${from}` : ''
  return `https://efts.sec.gov/LATEST/search-index?${q.slice(1)}${q ? '&' : ''}forms=${forms}&ciks=${ciks.join(',')}&dateRange=custom&startdt=${startdt}&enddt=${enddt}${page}`
}

export interface CreditDeps {
  raw: RawStore
  fetcher: SourceFetcher
  now: Date
  /** Override the per-run caps (tests, a local backfill). */
  trackedPerRun?: number
  sweepPerRun?: number
  /** Skip the sweep (tests of the tracked path). */
  sweep?: boolean
}

export class RateLimited extends Error {}

/** Every page of one search; throws RateLimited on a 429. */
export async function searchAll(
  fetcher: SourceFetcher,
  sourceId: string,
  url: (from: number) => string,
  kind: DocKind,
  prefer?: (cik: string) => boolean,
): Promise<{ docs: CreditDoc[]; total: number; complete: boolean }> {
  const docs: CreditDoc[] = []
  let total = 0
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await fetcher({ source_id: sourceId, url: url(page * 100), ext: 'json' })
    if (!res.ok) {
      if (res.status === 429) throw new RateLimited()
      throw new Error(`${sourceId}: ${res.detail}`)
    }
    const hits = creditHits(res.text, kind, prefer)
    total = hits.total
    docs.push(...hits.docs)
    // A page of raw hits is 100; fewer means the last page.
    const raw = (JSON.parse(res.text) as { hits: { hits: unknown[] } }).hits.hits.length
    if (raw < 100 || (page + 1) * 100 >= total) return { docs, total, complete: true }
  }
  return { docs, total, complete: false }
}

/** Stores documents found as pending; a document already stored keeps its row. */
export async function addPending(
  db: PipelineDb,
  docs: readonly CreditDoc[],
  kind: DocKind,
  scope: Scope,
  now: string,
): Promise<number> {
  let added = 0
  for (const d of docs) {
    const res = await db
      .insert(tables.creditDocuments)
      .values({
        document_id: d.document_id,
        accession_no: d.accession_no,
        cik: d.cik,
        filer: d.filer,
        form: d.form,
        file_type: d.file_type,
        filed: d.filed,
        kind,
        scope: ISSUER_BY_CIK.has(d.cik) && kind === 'term-sheet' ? 'tracked' : scope,
        status: 'pending',
        detail: null,
        raw_key: null,
        tranches: 0,
        source_url: d.url,
        fetched_at: now,
      })
      .onConflictDoNothing()
      .returning({ id: tables.creditDocuments.document_id })
    added += res.length
  }
  return added
}
