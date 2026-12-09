// The financing reader, run by credit:read after the raise reads. For every 10-Q, 10-K and
// 20-F a tracked company filed since RAISES_SINCE, it reads what the company itself says it
// raised, the check on the raises read from 8-Ks and prospectus supplements (raises.ts):
//   1. Discovery: the EDGAR submissions feeds of the companies due this run (the obligations
//      reader's groups; shareFeeds serves each feed once a run).
//   2. Reads: at most CASH_FLOW_FILINGS_PER_RUN filings, newest first. FilingSummary.xml names
//      the cash-flow statement's R page; its financing inflows are classified
//      (parse/cash-flow.ts) and stored per column as filed. The primary document gives the
//      shares sold at the market and their proceeds (parse/atm-sales.ts). Both pages are kept
//      in R2. A filing with no cash-flow statement the reader can find is `none`, a gap.
// The comparative columns of the newest 10-K and 10-Qs reach back over every year since
// 2024, so only the recent feed is read. On a SEC 429 the run stops and spools one ops event.

import { and, desc, eq, lt, or } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import { recordOpsEvent } from '#server/utils/ops'
import type { SourceFetcher } from '#layers/core/server/utils/pipeline-fetch'
import type { RawStore } from '#layers/core/server/utils/pipeline-raw'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { pageText } from '#layers/core/server/utils/quote-match'
import { archiveUrl, submissionsUrl } from '#layers/core/server/pipeline/edgar'
import { FAILED_RETRY_MS, KIND_READ_FAILED } from './ingest'
import type { CreditIssuer } from './issuers'
import { feedsDue, periodicFilings } from './obligations'
import { parseAtmSales } from './parse/atm-sales'
import { cashFlowReport, classifyLine, parseCashFlow } from './parse/cash-flow'
import { RAISES_SINCE } from './raises'
import { RateLimited } from './search'

/** Three fetches a filing (summary, statement, primary document), so few a run. */
export const CASH_FLOW_FILINGS_PER_RUN = 4

export interface CashFlowDeps {
  raw: RawStore
  fetcher: SourceFetcher
  now: Date
  /** Override the per-run cap (tests, a local backfill). */
  filingsPerRun?: number
  /** Read every company's feed this run, not one group's (tests, a local backfill). */
  allFeeds?: boolean
}

export interface CashFlowReadReport {
  feeds: string[]
  found: number
  read: { accession_no: string; ticker: string; status: string; lines: number; atm: number }[]
  unsearched: string[]
  rate_limited: boolean
}

async function fetchOrThrow(deps: CashFlowDeps, source_id: string, url: string, ext: string) {
  const res = await deps.fetcher({ source_id, url, ext })
  if (!res.ok && res.status === 429) throw new RateLimited()
  return res
}

async function discover(db: PipelineDb, deps: CashFlowDeps, issuer: CreditIssuer) {
  const res = await fetchOrThrow(
    deps,
    `credit-submissions-${issuer.ticker.toLowerCase()}`,
    submissionsUrl(issuer.cik),
    'json',
  )
  if (!res.ok) throw new Error(`${issuer.ticker} submissions: ${res.detail}`)
  const now = deps.now.toISOString()
  let added = 0
  for (const f of periodicFilings(res.text, issuer.cik, RAISES_SINCE)) {
    const rows = await db
      .insert(tables.cashFlowFilings)
      .values({
        accession_no: f.accession_no,
        cik: String(Number(issuer.cik)),
        ticker: issuer.ticker,
        form: f.form,
        filed: f.filed,
        report_date: f.report_date,
        status: 'pending',
        detail: null,
        report: null,
        lines: 0,
        atm_sales: 0,
        raw_key: null,
        source_url: f.url,
        fetched_at: now,
      })
      .onConflictDoNothing()
      .returning({ id: tables.cashFlowFilings.accession_no })
    added += rows.length
  }
  return added
}

type FilingRow = typeof tables.cashFlowFilings.$inferSelect

async function dueFilings(db: PipelineDb, limit: number, now: Date): Promise<FilingRow[]> {
  const retryBefore = new Date(now.getTime() - FAILED_RETRY_MS).toISOString()
  return db
    .select()
    .from(tables.cashFlowFilings)
    .where(
      or(
        eq(tables.cashFlowFilings.status, 'pending'),
        and(
          eq(tables.cashFlowFilings.status, 'failed'),
          lt(tables.cashFlowFilings.fetched_at, retryBefore),
        ),
      ),
    )
    .orderBy(desc(tables.cashFlowFilings.filed))
    .limit(limit)
}

async function mark(
  db: PipelineDb,
  f: FilingRow,
  status: string,
  fetched_at: string,
  extra: Partial<Pick<FilingRow, 'detail' | 'report' | 'lines' | 'atm_sales' | 'raw_key'>> = {},
) {
  await db
    .update(tables.cashFlowFilings)
    .set({
      status,
      fetched_at,
      detail: extra.detail ?? null,
      report: extra.report ?? f.report,
      lines: extra.lines ?? 0,
      atm_sales: extra.atm_sales ?? 0,
      raw_key: extra.raw_key ?? f.raw_key,
    })
    .where(eq(tables.cashFlowFilings.accession_no, f.accession_no))
}

/** The financing inflows a statement states, one row per line and column, as filed. */
async function writeLines(
  db: PipelineDb,
  f: FilingRow,
  html: string,
  src: { raw_key: string; source_url: string },
  now: string,
): Promise<number> {
  const statement = parseCashFlow(html)
  let written = 0
  for (const line of statement.financing) {
    const kind = classifyLine(line.element, line.label)
    if (!kind) continue
    for (const [i, col] of statement.columns.entries()) {
      const value = line.values[i]
      if (value === null || value === undefined) continue
      const rows = await db
        .insert(tables.financingLines)
        .values({
          id: `${f.accession_no}|${line.element}|${col.end}|${col.months}`,
          cik: f.cik,
          ticker: f.ticker,
          accession_no: f.accession_no,
          form: f.form,
          filed: f.filed,
          element: line.element,
          label: line.label,
          bucket: kind.bucket,
          atm: kind.atm,
          period_end: col.end,
          months: col.months,
          value,
          raw_key: src.raw_key,
          source_url: src.source_url,
          fetched_at: now,
        })
        .onConflictDoNothing()
        .returning({ id: tables.financingLines.id })
      written += rows.length
    }
  }
  return written
}

/** The at-the-market sales the primary document states. */
async function writeAtmSales(
  db: PipelineDb,
  deps: CashFlowDeps,
  f: FilingRow,
  now: string,
): Promise<number | { failed: string }> {
  const res = await fetchOrThrow(
    deps,
    `credit-cash-flow-doc-${f.accession_no}`,
    f.source_url,
    'html',
  )
  if (!res.ok) return { failed: res.detail }
  const sales = parseAtmSales(pageText(res.text), f.filed)
  if (sales.length === 0) return 0
  const key = `credit/cash-flow/${f.cik}/${f.accession_no}-primary.htm`
  await deps.raw.put(key, res.text, 'text/html')
  for (const [i, s] of sales.entries()) {
    await db
      .insert(tables.atmSales)
      .values({
        id: `${f.accession_no}#${i + 1}`,
        cik: f.cik,
        ticker: f.ticker,
        accession_no: f.accession_no,
        form: f.form,
        filed: f.filed,
        ...s,
        raw_key: key,
        source_url: f.source_url,
        fetched_at: now,
      })
      .onConflictDoNothing()
  }
  return sales.length
}

/** Reads one filing; returns its new status and what it wrote. */
async function readFiling(
  db: PipelineDb,
  deps: CashFlowDeps,
  f: FilingRow,
): Promise<{ status: string; lines: number; atm: number }> {
  const now = deps.now.toISOString()
  const summary = await fetchOrThrow(
    deps,
    `credit-cash-flow-summary-${f.accession_no}`,
    archiveUrl(f.cik, f.accession_no, 'FilingSummary.xml'),
    'xml',
  )
  if (!summary.ok) {
    await mark(db, f, 'failed', now, { detail: `FilingSummary.xml: ${summary.detail}` })
    return { status: 'failed', lines: 0, atm: 0 }
  }
  const report = cashFlowReport(summary.text)
  const atm = await writeAtmSales(db, deps, f, now)
  if (typeof atm !== 'number') {
    await mark(db, f, 'failed', now, { detail: `primary document: ${atm.failed}` })
    return { status: 'failed', lines: 0, atm: 0 }
  }
  if (!report) {
    await mark(db, f, 'none', now, {
      detail: 'FilingSummary.xml lists no cash-flow statement',
      atm_sales: atm,
    })
    return { status: 'none', lines: 0, atm }
  }
  const url = archiveUrl(f.cik, f.accession_no, report)
  const page = await fetchOrThrow(deps, `credit-cash-flow-${f.accession_no}`, url, 'html')
  if (!page.ok) {
    await mark(db, f, 'failed', now, { detail: `${report}: ${page.detail}`, report })
    return { status: 'failed', lines: 0, atm: 0 }
  }
  const key = `credit/cash-flow/${f.cik}/${f.accession_no}.htm`
  await deps.raw.put(key, page.text, 'text/html')
  const lines = await writeLines(db, f, page.text, { raw_key: key, source_url: url }, now)
  await mark(db, f, 'read', now, { report, lines, atm_sales: atm, raw_key: key })
  return { status: 'read', lines, atm }
}

export async function runCashFlowReads(
  db: PipelineDb,
  deps: CashFlowDeps,
): Promise<CashFlowReadReport> {
  const report: CashFlowReadReport = {
    feeds: [],
    found: 0,
    read: [],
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
    for (const f of await dueFilings(
      db,
      deps.filingsPerRun ?? CASH_FLOW_FILINGS_PER_RUN,
      deps.now,
    )) {
      try {
        const r = await readFiling(db, deps, f)
        report.read.push({ accession_no: f.accession_no, ticker: f.ticker, ...r })
      } catch (error) {
        if (error instanceof RateLimited) throw error
        await mark(db, f, 'failed', now, { detail: String(error) })
        await recordOpsEvent(db, {
          kind: KIND_READ_FAILED,
          detail: `${f.ticker} ${f.form} ${f.accession_no} cash flow: ${String(error)}`,
        })
        report.read.push({
          accession_no: f.accession_no,
          ticker: f.ticker,
          status: 'failed',
          lines: 0,
          atm: 0,
        })
      }
    }
  } catch (error) {
    if (!(error instanceof RateLimited)) throw error
    report.rate_limited = true
    await recordOpsEvent(db, {
      kind: KIND_READ_FAILED,
      detail: 'SEC answered 429; the rest of this run’s cash-flow reads wait for the next run',
    })
  }
  return report
}
