// Finding campus vehicles spv.ts doesn't list yet. Run by credit:read after the N-PORT reads,
// in three steps, none of which takes a name from the model alone:
//
// 1. Search. Once a day (SEARCH_HOUR UTC, or at once while nothing is stored), EDGAR's
//    full-text search is asked for each phrase in SPV_SEARCHES: wording only a campus vehicle's
//    disclosure uses (a campus "leased to" its tenant, a tenant's residual value guarantee to
//    one, a utility's contract with the campus's "developer, land owner and lessor"). Each new
//    document is stored as `found`.
// 2. Fetch. At most DOCS_PER_RUN found documents a run are fetched and kept in R2, with the
//    count of excerpts around the phrase. The judge reads them (spv-review.ts), and every tie it
//    sends is checked against the stored bytes before it is kept.
// 3. The notes. A vehicle whose ties pass the publish gate (an issuer tie that names its campus
//    or tenant, and a tenant tie for the same campus) is `tied`. Its holders' N-PORT reports are
//    then searched by its name, and a holding filed under that name (sameIssuer) gives the issuer
//    number (cusip6) its notes are matched on. Only then is it `published`, and spvVehicles()
//    lists it beside the hand-read vehicles for every reader. A name that only looks right gets
//    no CUSIP: that is the check that keeps a lookalike (Colossus AcquireCo) out.
//
// On a SEC 429 the run stops.

import { and, asc, eq, isNull, lt, or } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import { recordOpsEvent } from '#server/utils/ops'
import type { SourceFetcher } from '#layers/core/server/utils/pipeline-fetch'
import type { RawStore } from '#layers/core/server/utils/pipeline-raw'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { archiveUrl } from '#layers/core/server/pipeline/edgar'
import { documentText } from '#layers/core/server/pipeline/document-text'
import type { SpvTie } from '../shared/types/credit'
import { FAILED_RETRY_MS, KIND_READ_FAILED } from './ingest'
import { CREDIT_ISSUERS, type CreditIssuer } from './issuers'
import { RateLimited } from './search'
import { nportHits } from './parse/nport-search'
import { SPV_VEHICLES, type SpvVehicle } from './spv'

/** The phrases searched, each set ANDed: wording a campus vehicle's disclosure uses. */
export const SPV_SEARCHES: readonly { key: string; phrases: readonly string[] }[] = [
  // Blue Owl's 10-Q on Beignet: "a data center campus leased to and operated by Meta".
  { key: 'campus-lessor', phrases: ['data center campus leased to'] },
  // Meta's 10-Q, and the utilities serving the same campus.
  { key: 'residual-value', phrases: ['residual value guarantee', 'data center campus'] },
  // DTE's contract with RD Michigan for Oracle's Saline campus.
  { key: 'land-owner', phrases: ['developer, land owner and lessor'] },
  { key: 'jv-144a', phrases: ['joint venture', 'data center campus', 'Rule 144A'] },
]

const FORMS = ['10-Q', '10-K', '8-K'] as const
export const DOCS_PER_RUN = 3
/** Tied vehicles whose holders are searched a run. */
export const NOTES_PER_RUN = 2
export const SEARCH_HOUR = 7
/** How far back a search with nothing stored reaches; after that, a month before its newest. */
const LOOKBACK_MS = 180 * 86_400_000
const OVERLAP_MS = 30 * 86_400_000
/** Fund reports read for a vehicle's notes a run. */
const NOTE_REPORTS = 3
/** How far back a vehicle's holders' reports are searched. */
const NOTES_DAYS = 200
/** Excerpts offered per document, and the characters each side of a phrase. */
const EXCERPTS = 6
const SPAN = 1_200

export interface SpvFindDeps {
  raw: RawStore
  fetcher: SourceFetcher
  now: Date
  /** Search every phrase this run, whatever the hour. */
  searchAll?: boolean
}

export interface SpvFindReport {
  searched: string[]
  found: number
  read: { document_id: string; status: string; excerpts: number }[]
  notes: { vehicle_key: string; status: string; detail: string | null }[]
  rate_limited: boolean
}

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** A company name as compared: case, punctuation and the corporate suffixes dropped. */
export const vehicleKey = (name: string): string =>
  name
    .toLowerCase()
    .replace(/&amp;/g, '&')
    .replace(/[’'`]/g, '')
    .replace(/[^a-z0-9&]+/g, ' ')
    .replace(/\b(llc|l l c|inc|incorporated|lp|l p|ltd|co|corp|corporation|company|plc)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/**
 * The phrase a vehicle's holders' reports are searched by: the first two words of its name.
 * Funds shorten a name (RD MICHIGAN PROP OWNER I), so the whole name would miss them;
 * sameIssuer() then holds each holding to the full name.
 */
export const noteSearch = (issuer: string): string =>
  issuer
    .replace(/[,.]?\s+(LLC|L\.L\.C\.|Inc\.?|LP|L\.P\.|Ltd\.?)\s*$/i, '')
    .split(/\s+/)
    .slice(0, 2)
    .join(' ')

const NUMERALS: Readonly<Record<string, string>> = { i: '1', ii: '2', iii: '3', iv: '4', v: '5' }

/**
 * Whether a fund's name for a holding's issuer is the vehicle's name: the same words in the
 * same order, each the vehicle's word, a shortening of it of three letters or more (PROP for
 * PROPERTY), or the same numeral (I for 1). BEIGNET INVESTOR LLC is Beignet Investor LLC;
 * BEIGNET HOLDINGS LLC is not.
 */
export function sameIssuer(fundName: string, issuer: string): boolean {
  const a = vehicleKey(fundName).split(' ')
  const b = vehicleKey(issuer).split(' ')
  if (a.length !== b.length || !a[0]) return false
  return a.every((w, i) => {
    const v = b[i]!
    const n = (x: string) => NUMERALS[x] ?? x
    return w === v || n(w) === n(v) || (w.length >= 3 && v.startsWith(w))
  })
}

const ALIASES: Readonly<Record<string, string>> = {
  google: 'GOOGL',
  'google cloud': 'GOOGL',
  'amazon web services': 'AMZN',
  aws: 'AMZN',
  'meta platforms': 'META',
  'oracle america': 'ORCL',
}

/** The tracked company a tenant name means, or null: the Worker's reading, never the model's. */
export function tenantOf(name: string): CreditIssuer | null {
  const k = vehicleKey(name)
  const alias = ALIASES[k]
  if (alias) return CREDIT_ISSUERS.find((i) => i.ticker === alias) ?? null
  return CREDIT_ISSUERS.find((i) => vehicleKey(i.name) === k) ?? null
}

export function searchUrl(phrases: readonly string[], startdt: string, enddt: string): string {
  const q = encodeURIComponent(phrases.map((p) => `"${p}"`).join(' '))
  return `https://efts.sec.gov/LATEST/search-index?q=${q}&forms=${FORMS.join(',')}&dateRange=custom&startdt=${startdt}&enddt=${enddt}`
}

export function noteSearchUrl(issuer: string, now: Date): string {
  const q = encodeURIComponent(`"${noteSearch(issuer)}"`)
  return `https://efts.sec.gov/LATEST/search-index?q=${q}&forms=NPORT-P&dateRange=custom&startdt=${day(now.getTime() - NOTES_DAYS * 86_400_000)}&enddt=${day(now.getTime())}`
}

export interface SpvDoc {
  document_id: string
  accession_no: string
  cik: string
  filer: string
  form: string
  file_type: string
  filed: string
  url: string
}

interface Hit {
  _id?: string
  _source?: {
    ciks?: string[]
    display_names?: string[]
    form?: string
    file_type?: string
    file_date?: string
  }
}

/** The documents a search answer lists that are read: a main document, or a contract or release exhibit. */
export function documentHits(body: string): SpvDoc[] {
  const doc = JSON.parse(body) as { hits?: { hits?: Hit[] } }
  if (!Array.isArray(doc.hits?.hits)) throw new Error('not an EDGAR full-text search answer')
  const out = new Map<string, SpvDoc>()
  for (const h of doc.hits.hits) {
    const s = h._source
    const m = /^(\d{10}-\d{2}-\d{6}):([\w.-]+\.html?)$/i.exec(h._id ?? '')
    const cik = s?.ciks?.[0]
    if (!m || !s || !cik || !/^\d+$/.test(cik)) continue
    const form = s.form ?? ''
    const file_type = s.file_type ?? ''
    if (!(FORMS as readonly string[]).includes(form)) continue
    if (file_type !== form && !/^EX-(10|99)(\.\d+)?$/.test(file_type)) continue
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s.file_date ?? '')) continue
    const [, accession_no, file] = m as unknown as [string, string, string]
    out.set(h._id!, {
      document_id: h._id!,
      accession_no,
      cik: String(Number(cik)),
      filer: (s.display_names?.[0] ?? `CIK ${Number(cik)}`)
        .replace(/\s*\(CIK \d+\)\s*$/, '')
        .replace(/\s*\([A-Z][A-Z., ]*\)\s*$/, '')
        .replace(/\s+/g, ' ')
        .trim(),
      form,
      file_type,
      filed: s.file_date!,
      url: archiveUrl(cik, accession_no, file),
    })
  }
  return [...out.values()].sort((a, b) => b.filed.localeCompare(a.filed))
}

/** Runs of the document's text around each phrase, merged where they overlap, verbatim. */
export function spvExcerpts(text: string, phrases: readonly string[]): string[] {
  const lower = text.toLowerCase()
  const spans: [number, number][] = []
  for (const p of phrases) {
    const needle = p.toLowerCase()
    let at = lower.indexOf(needle)
    while (at !== -1) {
      spans.push([Math.max(0, at - SPAN), Math.min(text.length, at + needle.length + SPAN)])
      at = lower.indexOf(needle, at + needle.length)
    }
  }
  spans.sort((a, b) => a[0] - b[0])
  const merged: [number, number][] = []
  for (const s of spans) {
    const last = merged.at(-1)
    if (last && s[0] <= last[1]) last[1] = Math.max(last[1], s[1])
    else merged.push([...s])
  }
  return merged.slice(0, EXCERPTS).map(([a, b]) => text.slice(a, b))
}

/**
 * The issuer number of the notes a fund's report holds under `issuer`'s name (sameIssuer), or
 * why there is none: no holding by that name, or holdings under more than one number.
 */
export function issuerNumber(
  xml: string,
  issuer: string,
): { cusip6: string; holdings: number } | { none: string } {
  const numbers = new Map<string, number>()
  for (const m of xml.matchAll(/<name>([^<]{1,200})<\/name>/g)) {
    if (!sameIssuer(m[1]!, issuer)) continue
    const at = m.index!
    const start = xml.lastIndexOf('<invstOrSec>', at)
    const end = xml.indexOf('</invstOrSec>', at)
    if (start === -1 || end === -1) continue
    const cusip = /<cusip>([0-9A-Z]{9})<\/cusip>/.exec(xml.slice(start, end))?.[1]
    if (!cusip) continue
    const six = cusip.slice(0, 6)
    numbers.set(six, (numbers.get(six) ?? 0) + 1)
  }
  if (numbers.size === 0) return { none: `no holding filed under ${issuer}` }
  if (numbers.size > 1) return { none: `holdings under ${[...numbers.keys()].join(', ')}` }
  const [[cusip6, holdings]] = [...numbers] as [[string, number]]
  return { cusip6, holdings }
}

async function fetchOrThrow(deps: SpvFindDeps, source_id: string, url: string, ext: string) {
  const res = await deps.fetcher({ source_id, url, ext })
  if (!res.ok && res.status === 429) throw new RateLimited()
  return res
}

const rawKey = (d: Pick<SpvDoc, 'document_id'>) =>
  `credit/spv-finds/${d.document_id.replace(':', '/')}`

async function search(db: PipelineDb, deps: SpvFindDeps, report: SpvFindReport) {
  const newest = new Map<string, string>()
  for (const r of await db
    .select({ search: tables.spvDocuments.search, filed: tables.spvDocuments.filed })
    .from(tables.spvDocuments)) {
    if ((newest.get(r.search) ?? '') < r.filed) newest.set(r.search, r.filed)
  }
  const now = deps.now.getTime()
  const at = deps.now.toISOString()
  for (const s of SPV_SEARCHES) {
    const last = newest.get(s.key)
    // Once a day; the first run, with nothing stored, at once.
    if (newest.size && !deps.searchAll && deps.now.getUTCHours() !== SEARCH_HOUR) continue
    const startdt = last
      ? day(Date.parse(`${last}T00:00:00Z`) - OVERLAP_MS)
      : day(now - LOOKBACK_MS)
    const res = await fetchOrThrow(
      deps,
      `credit-spv-find-${s.key}`,
      searchUrl(s.phrases, startdt, day(now)),
      'json',
    )
    if (!res.ok) throw new Error(`${s.key} search: ${res.detail}`)
    report.searched.push(s.key)
    for (const d of documentHits(res.text)) {
      const rows = await db
        .insert(tables.spvDocuments)
        .values({
          document_id: d.document_id,
          accession_no: d.accession_no,
          cik: d.cik,
          filer: d.filer,
          form: d.form,
          file_type: d.file_type,
          filed: d.filed,
          search: s.key,
          status: 'found',
          detail: null,
          raw_key: null,
          excerpts: 0,
          judged_at: null,
          source_url: d.url,
          fetched_at: at,
        })
        .onConflictDoNothing()
        .returning({ id: tables.spvDocuments.document_id })
      report.found += rows.length
    }
  }
}

async function fetchDocuments(db: PipelineDb, deps: SpvFindDeps, report: SpvFindReport) {
  const at = deps.now.toISOString()
  const retryBefore = new Date(deps.now.getTime() - FAILED_RETRY_MS).toISOString()
  const due = await db
    .select()
    .from(tables.spvDocuments)
    .where(
      or(
        eq(tables.spvDocuments.status, 'found'),
        and(
          eq(tables.spvDocuments.status, 'failed'),
          lt(tables.spvDocuments.fetched_at, retryBefore),
        ),
      ),
    )
    .orderBy(asc(tables.spvDocuments.filed))
    .limit(DOCS_PER_RUN)
  for (const d of due) {
    const res = await fetchOrThrow(deps, `credit-spv-doc-${d.accession_no}`, d.source_url, 'html')
    if (!res.ok) {
      await db
        .update(tables.spvDocuments)
        .set({ status: 'failed', detail: res.detail, fetched_at: at })
        .where(eq(tables.spvDocuments.document_id, d.document_id))
      report.read.push({ document_id: d.document_id, status: 'failed', excerpts: 0 })
      continue
    }
    const key = rawKey(d)
    await deps.raw.put(key, res.text, 'text/html')
    const phrases = SPV_SEARCHES.find((s) => s.key === d.search)?.phrases ?? []
    const excerpts = spvExcerpts(documentText(res.text), phrases).length
    await db
      .update(tables.spvDocuments)
      .set({ status: 'read', detail: null, raw_key: key, excerpts, fetched_at: at })
      .where(eq(tables.spvDocuments.document_id, d.document_id))
    report.read.push({ document_id: d.document_id, status: 'read', excerpts })
  }
}

/** For each tied vehicle, the issuer number its holders' reports give its notes, if any. */
async function findNotes(db: PipelineDb, deps: SpvFindDeps, report: SpvFindReport) {
  const at = deps.now.toISOString()
  const retryBefore = new Date(deps.now.getTime() - FAILED_RETRY_MS).toISOString()
  const due = await db
    .select()
    .from(tables.spvFoundVehicles)
    .where(
      and(
        eq(tables.spvFoundVehicles.status, 'tied'),
        or(
          isNull(tables.spvFoundVehicles.checked_at),
          lt(tables.spvFoundVehicles.checked_at, retryBefore),
        ),
      ),
    )
    .limit(NOTES_PER_RUN)
  for (const v of due) {
    const set = (status: string, detail: string | null, extra: object = {}) =>
      db
        .update(tables.spvFoundVehicles)
        .set({ status, detail, checked_at: at, ...extra })
        .where(eq(tables.spvFoundVehicles.vehicle_key, v.vehicle_key))
    const res = await fetchOrThrow(
      deps,
      `credit-spv-notes-${v.vehicle_key.replace(/\W+/g, '-')}`,
      noteSearchUrl(v.issuer, deps.now),
      'json',
    )
    if (!res.ok) {
      await set('tied', `search: ${res.detail}`)
      report.notes.push({ vehicle_key: v.vehicle_key, status: 'tied', detail: res.detail })
      continue
    }
    const hits = nportHits(res.text).slice(0, NOTE_REPORTS)
    let found: { cusip6: string } | null = null
    let why = 'no fund report names it'
    for (const h of hits) {
      const xml = await fetchOrThrow(
        deps,
        `credit-spv-nport-${h.accession_no}`,
        archiveUrl(h.cik, h.accession_no, 'primary_doc.xml'),
        'xml',
      )
      if (!xml.ok) {
        why = `${h.filer} N-PORT: ${xml.detail}`
        continue
      }
      const n = issuerNumber(xml.text, v.issuer)
      if ('cusip6' in n) {
        found = n
        break
      }
      why = `${h.filer} N-PORT: ${n.none}`
    }
    if (found) {
      await set('published', null, {
        cusip6: found.cusip6,
        search: noteSearch(v.issuer),
        published_at: at,
      })
      report.notes.push({ vehicle_key: v.vehicle_key, status: 'published', detail: found.cusip6 })
    } else {
      await set('tied', why)
      report.notes.push({ vehicle_key: v.vehicle_key, status: 'tied', detail: why })
    }
  }
}

export async function runSpvFinds(db: PipelineDb, deps: SpvFindDeps): Promise<SpvFindReport> {
  const report: SpvFindReport = { searched: [], found: 0, read: [], notes: [], rate_limited: false }
  try {
    try {
      await search(db, deps, report)
    } catch (error) {
      if (error instanceof RateLimited) throw error
      await recordOpsEvent(db, {
        kind: KIND_READ_FAILED,
        detail: `campus-vehicle ${String(error)}`,
      })
    }
    await fetchDocuments(db, deps, report)
    await findNotes(db, deps, report)
  } catch (error) {
    if (!(error instanceof RateLimited)) throw error
    report.rate_limited = true
    await recordOpsEvent(db, {
      kind: KIND_READ_FAILED,
      detail: 'SEC answered 429; the rest of this run’s campus-vehicle finds wait for the next run',
    })
  }
  return report
}

/** Whether a vehicle is one spv.ts lists by hand. */
export const handListed = (issuer: string): boolean =>
  SPV_VEHICLES.some((v) => vehicleKey(v.issuer) === vehicleKey(issuer))

/**
 * Every campus vehicle the readers read: the hand-read ones in spv.ts, then each the judge
 * found and the Worker published, with its checked ties.
 */
export async function spvVehicles(db: PipelineDb): Promise<SpvVehicle[]> {
  const found = await db
    .select()
    .from(tables.spvFoundVehicles)
    .where(eq(tables.spvFoundVehicles.status, 'published'))
  if (!found.length) return [...SPV_VEHICLES]
  const ties = await db.select().from(tables.spvFoundTies)
  const out: SpvVehicle[] = [...SPV_VEHICLES]
  for (const v of found) {
    if (!v.cusip6 || !v.search || handListed(v.issuer)) continue
    const tenant = CREDIT_ISSUERS.find((i) => i.ticker === v.tenant_ticker)
    if (!tenant) continue
    out.push({
      id: `found-${v.vehicle_key.replace(/\W+/g, '-')}`,
      issuer: v.issuer,
      search: v.search,
      cusip6: v.cusip6,
      tenant: tenant.name,
      tenant_ticker: tenant.ticker,
      campus: v.campus,
      sites: [],
      found: true,
      ties: ties
        .filter((t) => t.vehicle_key === v.vehicle_key)
        .sort(
          (a, b) => a.role.localeCompare(b.role) || a.first_seen_at.localeCompare(b.first_seen_at),
        )
        .map((t): SpvTie => ({
          role: t.role as SpvTie['role'],
          filer: t.filer,
          form: t.form,
          quote: t.quote,
          accession_no: t.accession_no,
          source_url: t.source_url,
          fetched_at: t.fetched_at,
        })),
    })
  }
  return out
}
