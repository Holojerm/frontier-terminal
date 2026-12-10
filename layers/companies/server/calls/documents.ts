// A call document a company hosts, as a call_documents row: the same row
// whether the hand list names it (curated/earnings-calls.json) or the reader
// found it on the company's page (discover.ts).

import * as tables from '#server/db/schema'
import { callCompany, type CallCompany } from './curated'
import { periodLabel, reportedQuarter } from './periods'

export const docId = (url: string) => contentHash({ call_document: url })

/** The quarter a call on `date` reported, for a company. */
export function reported(c: CallCompany, date: string) {
  const q = reportedQuarter(c.fy_end_month, date)
  return { q, label: periodLabel(c.fy_end_month, q) }
}

export interface HostedDocument {
  ticker: string
  call_date: string
  kind: 'transcript' | 'remarks' | 'audio'
  url: string
  page_url: string
  produced_by: string | null
  job_id?: string
  submitted_at?: string
  estimate_usd?: number
}

/**
 * Bound parameters of one row: the 18 values set below and the two column
 * defaults (statements, attempts) drizzle binds for a multi-row insert.
 */
const HOSTED_ROW_PARAMS = 20
export const HOSTED_ROWS_PER_STATEMENT = Math.floor(D1_MAX_BOUND_PARAMS / HOSTED_ROW_PARAMS)

export function hostedRow(d: HostedDocument, at: string): typeof tables.callDocuments.$inferInsert {
  const { q, label } = reported(callCompany(d.ticker), d.call_date)
  return {
    id: docId(d.url),
    ticker: d.ticker,
    call_date: d.call_date,
    period_label: label,
    fiscal_year: q.fiscal_year,
    fiscal_quarter: q.quarter!,
    kind: d.kind,
    url: d.url,
    page_url: d.page_url,
    produced_by: d.kind === 'audio' ? 'AssemblyAI' : d.produced_by,
    accession_no: null,
    status: d.job_id ? 'submitted' : 'pending',
    job_id: d.job_id ?? null,
    submitted_at: d.submitted_at ?? null,
    cost_usd: d.estimate_usd ?? null,
    first_seen_at: at,
    source_url: d.url,
    fetched_at: at,
  }
}

/** Insert hosted documents not held yet, a few rows a statement and one round trip per batch. */
export async function insertHosted(
  db: PipelineDb,
  rows: (typeof tables.callDocuments.$inferInsert)[],
): Promise<void> {
  await runStatements(
    db,
    chunk(rows, HOSTED_ROWS_PER_STATEMENT).map((part) =>
      db.insert(tables.callDocuments).values(part).onConflictDoNothing(),
    ),
  )
}
