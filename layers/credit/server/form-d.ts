// The Form D reader, run by credit:read after the financing reads. The private companies on
// the platform that file with the SEC at all file Form D (issuers.ts PRIVATE_FILERS): a notice
// within 15 days of the first sale in a round sold without registration, and a D/A when its
// figures change. Each run reads their submissions feeds (two small fetches), records every
// D and D/A filed since RAISES_SINCE as `pending`, and reads at most FORM_D_PER_RUN of them,
// newest first: the notice's XML is parsed (parse/form-d.ts) and kept in R2. A notice whose
// XML doesn't parse is `failed`, retried after a day. On a SEC 429 the run stops.

import { and, desc, eq, lt, or } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import { recordOpsEvent } from '#server/utils/ops'
import type { SourceFetcher } from '#layers/core/server/utils/pipeline-fetch'
import type { RawStore } from '#layers/core/server/utils/pipeline-raw'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { archiveUrl, feedRows, submissionsUrl } from '#layers/core/server/pipeline/edgar'
import { FAILED_RETRY_MS, KIND_READ_FAILED } from './ingest'
import { PRIVATE_FILERS, type PrivateFiler } from './issuers'
import { parseFormD } from './parse/form-d'
import { RAISES_SINCE } from './raises'
import { RateLimited } from './search'

export const FORM_D_PER_RUN = 6

export interface FormDDeps {
  raw: RawStore
  fetcher: SourceFetcher
  now: Date
  filingsPerRun?: number
}

export interface FormDReadReport {
  feeds: string[]
  found: number
  read: { accession_no: string; entity_id: string; status: string }[]
  unsearched: string[]
  rate_limited: boolean
}

async function fetchOrThrow(deps: FormDDeps, source_id: string, url: string, ext: string) {
  const res = await deps.fetcher({ source_id, url, ext })
  if (!res.ok && res.status === 429) throw new RateLimited()
  return res
}

async function discover(db: PipelineDb, deps: FormDDeps, filer: PrivateFiler): Promise<number> {
  const res = await fetchOrThrow(
    deps,
    `credit-submissions-${filer.entity_id}`,
    submissionsUrl(filer.cik),
    'json',
  )
  if (!res.ok) throw new Error(`${filer.name} submissions: ${res.detail}`)
  const now = deps.now.toISOString()
  let added = 0
  for (const r of feedRows(res.text, filer.cik)) {
    if ((r.form !== 'D' && r.form !== 'D/A') || r.filed < RAISES_SINCE) continue
    const rows = await db
      .insert(tables.formDFilings)
      .values({
        accession_no: r.accession_no,
        entity_id: filer.entity_id,
        cik: String(Number(filer.cik)),
        issuer: filer.name,
        form: r.form,
        filed: r.filed,
        status: 'pending',
        detail: null,
        offering_key: null,
        first_sale: null,
        more_than_one_year: null,
        securities: null,
        exemptions: null,
        total_offering: null,
        amount_sold: null,
        remaining: null,
        investors: null,
        clarification: null,
        raw_key: null,
        // The notice as EDGAR renders it for a reader; the XML beside it is what is parsed.
        source_url: archiveUrl(filer.cik, r.accession_no, r.primary || 'primary_doc.xml'),
        fetched_at: now,
      })
      .onConflictDoNothing()
      .returning({ id: tables.formDFilings.accession_no })
    added += rows.length
  }
  return added
}

type NoticeRow = typeof tables.formDFilings.$inferSelect

async function dueNotices(db: PipelineDb, limit: number, now: Date): Promise<NoticeRow[]> {
  const retryBefore = new Date(now.getTime() - FAILED_RETRY_MS).toISOString()
  return db
    .select()
    .from(tables.formDFilings)
    .where(
      or(
        eq(tables.formDFilings.status, 'pending'),
        and(
          eq(tables.formDFilings.status, 'failed'),
          lt(tables.formDFilings.fetched_at, retryBefore),
        ),
      ),
    )
    .orderBy(desc(tables.formDFilings.filed))
    .limit(limit)
}

async function readNotice(db: PipelineDb, deps: FormDDeps, f: NoticeRow): Promise<string> {
  const now = deps.now.toISOString()
  const res = await fetchOrThrow(
    deps,
    `credit-form-d-${f.accession_no}`,
    archiveUrl(f.cik, f.accession_no, 'primary_doc.xml'),
    'xml',
  )
  if (!res.ok) {
    await db
      .update(tables.formDFilings)
      .set({ status: 'failed', detail: res.detail, fetched_at: now })
      .where(eq(tables.formDFilings.accession_no, f.accession_no))
    return 'failed'
  }
  const n = parseFormD(res.text)
  const key = `credit/form-d/${f.cik}/${f.accession_no}.xml`
  await deps.raw.put(key, res.text, 'application/xml')
  await db
    .update(tables.formDFilings)
    .set({
      status: 'read',
      detail: null,
      form: n.form,
      offering_key: n.previous_accession ?? f.accession_no,
      first_sale: n.first_sale,
      more_than_one_year: n.more_than_one_year,
      securities: n.securities.join(','),
      exemptions: n.exemptions.join(','),
      total_offering: n.total_offering,
      amount_sold: n.amount_sold,
      remaining: n.remaining,
      investors: n.investors,
      clarification: n.clarification,
      raw_key: key,
      fetched_at: now,
    })
    .where(eq(tables.formDFilings.accession_no, f.accession_no))
  return 'read'
}

export async function runFormDReads(db: PipelineDb, deps: FormDDeps): Promise<FormDReadReport> {
  const report: FormDReadReport = {
    feeds: [],
    found: 0,
    read: [],
    unsearched: [],
    rate_limited: false,
  }
  const now = deps.now.toISOString()
  try {
    for (const filer of PRIVATE_FILERS) {
      try {
        report.found += await discover(db, deps, filer)
        report.feeds.push(filer.entity_id)
      } catch (error) {
        if (error instanceof RateLimited) throw error
        report.unsearched.push(String(error))
      }
    }
    for (const f of await dueNotices(db, deps.filingsPerRun ?? FORM_D_PER_RUN, deps.now)) {
      try {
        const status = await readNotice(db, deps, f)
        report.read.push({ accession_no: f.accession_no, entity_id: f.entity_id, status })
      } catch (error) {
        if (error instanceof RateLimited) throw error
        await db
          .update(tables.formDFilings)
          .set({ status: 'failed', detail: String(error), fetched_at: now })
          .where(eq(tables.formDFilings.accession_no, f.accession_no))
        await recordOpsEvent(db, {
          kind: KIND_READ_FAILED,
          detail: `${f.issuer} ${f.form} ${f.accession_no}: ${String(error)}`,
        })
        report.read.push({ accession_no: f.accession_no, entity_id: f.entity_id, status: 'failed' })
      }
    }
  } catch (error) {
    if (!(error instanceof RateLimited)) throw error
    report.rate_limited = true
    await recordOpsEvent(db, {
      kind: KIND_READ_FAILED,
      detail: 'SEC answered 429; the rest of this run’s Form D reads wait for the next run',
    })
  }
  return report
}
