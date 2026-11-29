// The off-balance-sheet obligations reader, run by credit:read after the new-issue reads.
// In order:
//   1. Discovery: the EDGAR submissions feeds of a quarter of the companies in issuers.ts
//      (each company every fourth run), for every 10-Q, 10-K and 20-F filed since
//      OBLIGATIONS_SINCE.
//   2. Reads: at most OBLIGATION_FILINGS_PER_RUN filings, newest first, each primary
//      document parsed (parse/obligations.ts). A filing that states an obligation is kept
//      in R2 and its rows written; one that states none is marked so and not kept.
//   3. The off-balance rule for the filings just read (obligation-alerts.ts).
// On a SEC 429 the run stops and spools one ops event.

import { and, desc, eq, lt, or } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import { recordOpsEvent } from '#server/utils/ops'
import type { SourceFetcher } from '#layers/core/server/utils/pipeline-fetch'
import type { RawStore } from '#layers/core/server/utils/pipeline-raw'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { FAILED_RETRY_MS, KIND_READ_FAILED } from './ingest'
import { CREDIT_ISSUERS, ISSUER_BY_CIK, type CreditIssuer } from './issuers'
import { writeOffBalanceAlerts } from './obligation-alerts'
import { parseObligations } from './parse/obligations'
import { RateLimited } from './search'

/** Filings filed before this are not read. */
export const OBLIGATIONS_SINCE = '2024-01-01'
/** A primary document runs to 7 MB, so few a run. */
export const OBLIGATION_FILINGS_PER_RUN = 4
/** The companies split into this many groups; a run reads one group's feeds. */
const FEED_GROUPS = 4

const FORMS = new Set(['10-Q', '10-K', '20-F'])

export interface PeriodicFiling {
  accession_no: string
  form: string
  filed: string
  report_date: string | null
  url: string
}

/**
 * Every original 10-Q, 10-K and 20-F in a submissions feed filed on or after `since`, with
 * its primary document's URL. Amendments are left out: they restate a part of a filing,
 * and the original's figures stay the ones first filed.
 */
export function periodicFilings(body: string, cik: string, since: string): PeriodicFiling[] {
  const doc = JSON.parse(body) as {
    cik?: string
    filings?: {
      recent?: {
        form: string[]
        accessionNumber: string[]
        filingDate: string[]
        reportDate?: string[]
        primaryDocument: string[]
      }
    }
  }
  const r = doc.filings?.recent
  if (!r) throw new Error('not an EDGAR submissions feed')
  if (Number(doc.cik) !== Number(cik)) throw new Error(`submissions feed is for CIK ${doc.cik}`)
  const out: PeriodicFiling[] = []
  for (let i = 0; i < r.form.length; i++) {
    const form = r.form[i]!
    const filed = r.filingDate[i]!
    const primary = r.primaryDocument[i]!
    if (!FORMS.has(form) || filed < since || !/^[\w.-]+\.htm$/.test(primary)) continue
    const accession_no = r.accessionNumber[i]!
    out.push({
      accession_no,
      form,
      filed,
      report_date: r.reportDate?.[i] || null,
      url: `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession_no.replace(/-/g, '')}/${primary}`,
    })
  }
  return out
}

export interface ObligationDeps {
  raw: RawStore
  fetcher: SourceFetcher
  now: Date
  /** Override the per-run cap (tests, a local backfill). */
  filingsPerRun?: number
  /** Read every company's feed this run, not one group's (tests, a local backfill). */
  allFeeds?: boolean
}

export interface ObligationReadReport {
  feeds: string[]
  found: number
  read: { accession_no: string; ticker: string; status: string; obligations: number }[]
  alerts: number
  unsearched: string[]
  rate_limited: boolean
}

/** The companies whose feeds this run reads: a quarter of them, turn by turn each hour. */
export function feedsDue(now: Date, all = false): CreditIssuer[] {
  if (all) return [...CREDIT_ISSUERS]
  const turn = Math.floor(now.getTime() / 3_600_000) % FEED_GROUPS
  return CREDIT_ISSUERS.filter((_, i) => i % FEED_GROUPS === turn)
}

async function discover(db: PipelineDb, deps: ObligationDeps, issuer: CreditIssuer) {
  const url = `https://data.sec.gov/submissions/CIK${issuer.cik}.json`
  const res = await deps.fetcher({
    source_id: `credit-submissions-${issuer.ticker.toLowerCase()}`,
    url,
    ext: 'json',
  })
  if (!res.ok) {
    if (res.status === 429) throw new RateLimited()
    throw new Error(`${issuer.ticker} submissions: ${res.detail}`)
  }
  const now = deps.now.toISOString()
  let added = 0
  for (const f of periodicFilings(res.text, issuer.cik, OBLIGATIONS_SINCE)) {
    const rows = await db
      .insert(tables.obligationFilings)
      .values({
        accession_no: f.accession_no,
        cik: String(Number(issuer.cik)),
        ticker: issuer.ticker,
        form: f.form,
        filed: f.filed,
        report_date: f.report_date,
        status: 'pending',
        detail: null,
        obligations: 0,
        raw_key: null,
        source_url: f.url,
        fetched_at: now,
      })
      .onConflictDoNothing()
      .returning({ id: tables.obligationFilings.accession_no })
    added += rows.length
  }
  return added
}

type FilingRow = typeof tables.obligationFilings.$inferSelect

async function dueFilings(db: PipelineDb, limit: number, now: Date): Promise<FilingRow[]> {
  const retryBefore = new Date(now.getTime() - FAILED_RETRY_MS).toISOString()
  return db
    .select()
    .from(tables.obligationFilings)
    .where(
      or(
        eq(tables.obligationFilings.status, 'pending'),
        and(
          eq(tables.obligationFilings.status, 'failed'),
          lt(tables.obligationFilings.fetched_at, retryBefore),
        ),
      ),
    )
    .orderBy(desc(tables.obligationFilings.filed))
    .limit(limit)
}

async function mark(
  db: PipelineDb,
  f: FilingRow,
  status: string,
  fetched_at: string,
  extra: { detail?: string | null; raw_key?: string | null; obligations?: number } = {},
) {
  await db
    .update(tables.obligationFilings)
    .set({
      status,
      fetched_at,
      detail: extra.detail ?? null,
      raw_key: extra.raw_key ?? f.raw_key,
      obligations: extra.obligations ?? 0,
    })
    .where(eq(tables.obligationFilings.accession_no, f.accession_no))
}

/** Reads one filing; returns its new status and how many obligations it stated. */
async function readFiling(
  db: PipelineDb,
  deps: ObligationDeps,
  f: FilingRow,
): Promise<{ status: string; obligations: number }> {
  const now = deps.now.toISOString()
  const res = await deps.fetcher({
    source_id: `credit-periodic-${f.accession_no}`,
    url: f.source_url,
    ext: 'html',
  })
  if (!res.ok) {
    if (res.status === 429) throw new RateLimited()
    await mark(db, f, 'failed', now, { detail: res.detail })
    return { status: 'failed', obligations: 0 }
  }
  const doc = parseObligations(res.text, { cik: f.cik, form: f.form })
  if (doc.facts.length === 0) {
    await mark(db, f, 'none', now)
    return { status: 'none', obligations: 0 }
  }
  const key = `credit/obligations/${f.cik}/${f.accession_no}.htm`
  await deps.raw.put(key, res.text, 'text/html')
  const issuer = ISSUER_BY_CIK.get(f.cik)
  for (const o of doc.facts) {
    await db
      .insert(tables.offBalanceObligations)
      .values({
        id: `${f.accession_no}|${o.concept ?? 'text'}|${o.dims}|${o.as_of}`,
        cik: f.cik,
        ticker: f.ticker,
        issuer: issuer?.name ?? f.ticker,
        kind: o.kind,
        concept: o.concept,
        dims: o.dims,
        as_of: o.as_of,
        value: o.value,
        basis: o.concept === null ? 'text' : 'xbrl',
        quote: o.quote,
        accession_no: f.accession_no,
        form: f.form,
        filed: f.filed,
        period_end: doc.period_end,
        raw_key: key,
        first_seen_at: now,
        source_url: f.source_url,
        fetched_at: now,
      })
      .onConflictDoNothing()
  }
  await mark(db, f, 'read', now, { raw_key: key, obligations: doc.facts.length })
  return { status: 'read', obligations: doc.facts.length }
}

export async function runObligationReads(
  db: PipelineDb,
  deps: ObligationDeps,
): Promise<ObligationReadReport> {
  const report: ObligationReadReport = {
    feeds: [],
    found: 0,
    read: [],
    alerts: 0,
    unsearched: [],
    rate_limited: false,
  }
  const now = deps.now.toISOString()
  try {
    for (const issuer of feedsDue(deps.now, deps.allFeeds)) {
      try {
        report.found += await discover(db, deps, issuer)
        report.feeds.push(issuer.ticker)
      } catch (error) {
        if (error instanceof RateLimited) throw error
        report.unsearched.push(String(error))
      }
    }
    const fresh: string[] = []
    for (const f of await dueFilings(
      db,
      deps.filingsPerRun ?? OBLIGATION_FILINGS_PER_RUN,
      deps.now,
    )) {
      try {
        const r = await readFiling(db, deps, f)
        report.read.push({ accession_no: f.accession_no, ticker: f.ticker, ...r })
        if (r.status === 'read') fresh.push(f.accession_no)
      } catch (error) {
        if (error instanceof RateLimited) throw error
        await mark(db, f, 'failed', now, { detail: String(error) })
        await recordOpsEvent(db, {
          kind: KIND_READ_FAILED,
          detail: `${f.ticker} ${f.form} ${f.accession_no}: ${String(error)}`,
        })
        report.read.push({
          accession_no: f.accession_no,
          ticker: f.ticker,
          status: 'failed',
          obligations: 0,
        })
      }
    }
    report.alerts = await writeOffBalanceAlerts(db, { now: deps.now, accessions: fresh })
  } catch (error) {
    if (!(error instanceof RateLimited)) throw error
    report.rate_limited = true
    await recordOpsEvent(db, {
      kind: KIND_READ_FAILED,
      detail: 'SEC answered 429; the rest of this run’s obligation reads wait for the next run',
    })
  }
  return report
}
