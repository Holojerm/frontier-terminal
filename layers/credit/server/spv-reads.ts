// The campus-vehicle reader, run by credit:read after the Form D reads. For each vehicle in
// spv.ts it asks EDGAR's full-text search for the N-PORT reports filed in the last
// SEARCH_DAYS that name it (once a day, at SEARCH_HOUR UTC, or at once for a vehicle with
// none recorded), records up to MARKS_PER_PERIOD reports per report period as `pending`, and
// reads at most SPV_REPORTS_PER_RUN of them, newest period first: the report's XML is parsed
// for the holdings whose CUSIP starts with any vehicle's issuer number (parse/nport.ts), each
// kept under the vehicle it belongs to, and the XML is kept in R2. A report recorded under one
// vehicle's search is not recorded again under another's. A report that names a vehicle but
// holds none of the notes is `none`. On a SEC
// 429 the run stops.

import { and, count, desc, eq, lt, or } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import { recordOpsEvent } from '#server/utils/ops'
import type { SourceFetcher } from '#layers/core/server/utils/pipeline-fetch'
import type { RawStore } from '#layers/core/server/utils/pipeline-raw'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { archiveUrl } from '#layers/core/server/pipeline/edgar'
import { FAILED_RETRY_MS, KIND_READ_FAILED } from './ingest'
import { parseNport } from './parse/nport'
import { RateLimited } from './search'
import { SPV_VEHICLES, type SpvVehicle } from './spv'

export const SPV_REPORTS_PER_RUN = 4
/** Fund reports kept per vehicle and report period. */
export const MARKS_PER_PERIOD = 12
/** How far back each search reaches: a quarter's reports are filed within 60 days of its end. */
export const SEARCH_DAYS = 200
/** The hour (UTC) of the daily search. */
export const SEARCH_HOUR = 6

export interface SpvDeps {
  raw: RawStore
  fetcher: SourceFetcher
  now: Date
  reportsPerRun?: number
  /** Search every vehicle this run, whatever the hour. */
  searchAll?: boolean
}

export interface SpvReadReport {
  searched: string[]
  found: number
  read: { accession_no: string; vehicle_id: string; status: string }[]
  unsearched: string[]
  rate_limited: boolean
}

export interface NportHit {
  accession_no: string
  cik: string
  filer: string
  period: string
  filed: string
}

const day = (d: Date) => d.toISOString().slice(0, 10)

export function spvSearchUrl(v: Pick<SpvVehicle, 'search'>, now: Date): string {
  const from = day(new Date(now.getTime() - SEARCH_DAYS * 86_400_000))
  const q = encodeURIComponent(`"${v.search}"`)
  return `https://efts.sec.gov/LATEST/search-index?q=${q}&forms=NPORT-P&dateRange=custom&startdt=${from}&enddt=${day(now)}`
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

async function fetchOrThrow(deps: SpvDeps, source_id: string, url: string, ext: string) {
  const res = await deps.fetcher({ source_id, url, ext })
  if (!res.ok && res.status === 429) throw new RateLimited()
  return res
}

async function searchDue(db: PipelineDb, deps: SpvDeps, v: SpvVehicle): Promise<boolean> {
  if (deps.searchAll || deps.now.getUTCHours() === SEARCH_HOUR) return true
  // A vehicle has been searched once a report is recorded under it, or a report another
  // vehicle's search found holds its notes.
  const [[r], [h]] = await Promise.all([
    db.select({ n: count() }).from(tables.spvReports).where(eq(tables.spvReports.vehicle_id, v.id)),
    db
      .select({ n: count() })
      .from(tables.spvHoldings)
      .where(eq(tables.spvHoldings.vehicle_id, v.id)),
  ])
  return (r?.n ?? 0) + (h?.n ?? 0) === 0
}

async function discover(db: PipelineDb, deps: SpvDeps, v: SpvVehicle): Promise<number> {
  const url = spvSearchUrl(v, deps.now)
  const res = await fetchOrThrow(deps, `credit-spv-search-${v.id}`, url, 'json')
  if (!res.ok) throw new Error(`${v.issuer} search: ${res.detail}`)
  const held = await db
    .select({ period: tables.spvReports.period, n: count() })
    .from(tables.spvReports)
    .where(eq(tables.spvReports.vehicle_id, v.id))
    .groupBy(tables.spvReports.period)
  const perPeriod = new Map(held.map((r) => [r.period, r.n]))
  const now = deps.now.toISOString()
  let added = 0
  const hits = nportHits(res.text).sort(
    (a, b) => b.period.localeCompare(a.period) || b.filed.localeCompare(a.filed),
  )
  for (const h of hits) {
    const n = perPeriod.get(h.period) ?? 0
    if (n >= MARKS_PER_PERIOD) continue
    const rows = await db
      .insert(tables.spvReports)
      .values({
        accession_no: h.accession_no,
        vehicle_id: v.id,
        cik: h.cik,
        filer: h.filer,
        period: h.period,
        filed: h.filed,
        status: 'pending',
        detail: null,
        series: null,
        raw_key: null,
        source_url: archiveUrl(h.cik, h.accession_no, 'primary_doc.xml'),
        fetched_at: now,
      })
      .onConflictDoNothing()
      .returning({ id: tables.spvReports.accession_no })
    if (rows.length) perPeriod.set(h.period, n + 1)
    added += rows.length
  }
  return added
}

type ReportRow = typeof tables.spvReports.$inferSelect

async function dueReports(db: PipelineDb, limit: number, now: Date): Promise<ReportRow[]> {
  const retryBefore = new Date(now.getTime() - FAILED_RETRY_MS).toISOString()
  return db
    .select()
    .from(tables.spvReports)
    .where(
      or(
        eq(tables.spvReports.status, 'pending'),
        and(eq(tables.spvReports.status, 'failed'), lt(tables.spvReports.fetched_at, retryBefore)),
      ),
    )
    .orderBy(desc(tables.spvReports.period), desc(tables.spvReports.filed))
    .limit(limit)
}

/** The vehicle a holding's CUSIP belongs to. */
const vehicleOf = (cusip: string) => SPV_VEHICLES.find((v) => cusip.startsWith(v.cusip6))

async function readReport(db: PipelineDb, deps: SpvDeps, r: ReportRow): Promise<string> {
  const now = deps.now.toISOString()
  const res = await fetchOrThrow(deps, `credit-spv-nport-${r.accession_no}`, r.source_url, 'xml')
  if (!res.ok) {
    await db
      .update(tables.spvReports)
      .set({ status: 'failed', detail: res.detail, fetched_at: now })
      .where(eq(tables.spvReports.accession_no, r.accession_no))
    return 'failed'
  }
  // Every vehicle's notes, whichever search found the report: one fund holds several.
  const report = parseNport(
    res.text,
    SPV_VEHICLES.map((v) => v.cusip6),
  )
  const key = `credit/nport/${r.cik}/${r.accession_no}.xml`
  await deps.raw.put(key, res.text, 'application/xml')
  for (const h of report.holdings) {
    const v = vehicleOf(h.cusip)
    if (!v) continue
    await db
      .insert(tables.spvHoldings)
      .values({
        id: `${r.accession_no}:${h.cusip}`,
        vehicle_id: v.id,
        accession_no: r.accession_no,
        filer: r.filer,
        series: report.series,
        period: report.period,
        ...h,
        source_url: r.source_url,
        fetched_at: now,
      })
      .onConflictDoNothing()
  }
  const status = report.holdings.length ? 'read' : 'none'
  await db
    .update(tables.spvReports)
    .set({
      status,
      detail: null,
      series: report.series,
      period: report.period,
      raw_key: key,
      fetched_at: now,
    })
    .where(eq(tables.spvReports.accession_no, r.accession_no))
  return status
}

export async function runSpvReads(db: PipelineDb, deps: SpvDeps): Promise<SpvReadReport> {
  const report: SpvReadReport = {
    searched: [],
    found: 0,
    read: [],
    unsearched: [],
    rate_limited: false,
  }
  const now = deps.now.toISOString()
  try {
    for (const v of SPV_VEHICLES) {
      if (!(await searchDue(db, deps, v))) continue
      try {
        report.found += await discover(db, deps, v)
        report.searched.push(v.id)
      } catch (error) {
        if (error instanceof RateLimited) throw error
        report.unsearched.push(String(error))
      }
    }
    for (const r of await dueReports(db, deps.reportsPerRun ?? SPV_REPORTS_PER_RUN, deps.now)) {
      try {
        const status = await readReport(db, deps, r)
        report.read.push({ accession_no: r.accession_no, vehicle_id: r.vehicle_id, status })
      } catch (error) {
        if (error instanceof RateLimited) throw error
        await db
          .update(tables.spvReports)
          .set({ status: 'failed', detail: String(error), fetched_at: now })
          .where(eq(tables.spvReports.accession_no, r.accession_no))
        await recordOpsEvent(db, {
          kind: KIND_READ_FAILED,
          detail: `${r.filer} N-PORT ${r.accession_no}: ${String(error)}`,
        })
        report.read.push({
          accession_no: r.accession_no,
          vehicle_id: r.vehicle_id,
          status: 'failed',
        })
      }
    }
  } catch (error) {
    if (!(error instanceof RateLimited)) throw error
    report.rate_limited = true
    await recordOpsEvent(db, {
      kind: KIND_READ_FAILED,
      detail: 'SEC answered 429; the rest of this run’s N-PORT reads wait for the next run',
    })
  }
  return report
}
