// The capital-raises reader, run by credit:read after the new-issue reads. It finds raises
// in the filings the SEC requires, not in press releases a company may skip: every 8-K
// with Item 2.03 (notes closed, a loan signed) or Item 3.02 (shares sold privately), every
// prospectus supplement (Form 424B2/3/4/5/7), and every 6-K a foreign filer furnishes in
// place of an 8-K (Nebius), read from its press-release exhibits. In order:
//   1. Discovery: the EDGAR submissions feeds of the companies due this run (the obligations
//      reader's groups, so one fetch serves both), and once each, any older page of a feed
//      reaching back to RAISES_SINCE.
//   2. Reads: at most RAISE_FILINGS_PER_RUN filings, newest first. A supplement whose primary
//      document is its filing-fee exhibit is read from the document its index lists for the
//      form. Each is parsed (parse/raises.ts) and gets a verdict: read, not-a-raise (with
//      the reason the filing gives) or unread (a shape the reader doesn't know, shown as a
//      gap, never guessed at). The bytes of every filing not ruled out are kept in R2.
//   3. Writes: raises to capital_raises, each filing's rows keyed to their deal (raise-store.ts);
//      straight notes a closing states to debt_offerings (basis closing-8k) unless a pricing
//      release of the same deal is stored. A filing read again replaces its own rows.
//   4. The raise rule for the raises just read (raise-alerts.ts).
// On a SEC 429 the run stops and spools one ops event.

import { and, desc, eq, lt, or } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import { recordOpsEvent } from '#server/utils/ops'
import type { FetchOutcome, SourceFetcher } from '#layers/core/server/utils/pipeline-fetch'
import type { RawStore } from '#layers/core/server/utils/pipeline-raw'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import {
  archiveUrl,
  feedPages,
  feedPageUrl,
  feedRows,
  pageRows,
  submissionsUrl,
  type FeedRow,
} from '#layers/core/server/pipeline/edgar'
import { FAILED_RETRY_MS, KIND_READ_FAILED } from './ingest'
import { ISSUER_BY_CIK, type CreditIssuer } from './issuers'
import { feedsDue } from './obligations'
import type { ReleaseNote } from './parse/pricing-release'
import {
  indexDocument,
  indexExhibits,
  isFeeExhibit,
  parseCurrentReport,
  parseForeignReport,
  parseProspectus,
  type RaiseRead,
} from './parse/raises'
import { filingText } from './parse/text'
import { firstDate } from './parse/values'
import { writeRaiseAlerts } from './raise-alerts'
import { insertRaises, rekeyRaises, sameDeal } from './raise-store'
import { RateLimited } from './search'

/** Filings filed before this are not read. */
export const RAISES_SINCE = '2024-01-01'
/** A supplement runs to a few MB and may take a second fetch, so few a run. */
export const RAISE_FILINGS_PER_RUN = 8

const PROSPECTUSES = new Set(['424B2', '424B3', '424B4', '424B5', '424B7'])
/** Item 2.03: a direct financial obligation. Item 3.02: an unregistered sale of equity. */
const RAISE_ITEMS = /(?:^|,)\s*(?:2\.03|3\.02)\s*(?=,|$)/

export interface RaiseCandidate {
  accession_no: string
  form: string
  items: string
  filed: string
  url: string
}

/**
 * The feed rows that may report a raise, filed on or after `since`: 8-Ks with Item 2.03 or
 * 3.02, prospectus supplements, and every 6-K (a foreign filer's report has no item numbers,
 * so its exhibits decide). Amendments are left out.
 */
export function raiseCandidates(
  rows: readonly FeedRow[],
  cik: string,
  since: string,
): RaiseCandidate[] {
  return rows
    .filter(
      (r) =>
        r.filed >= since &&
        /^[\w.-]+\.html?$/.test(r.primary) &&
        (PROSPECTUSES.has(r.form) ||
          r.form === '6-K' ||
          (r.form === '8-K' && RAISE_ITEMS.test(r.items))),
    )
    .map((r) => ({
      accession_no: r.accession_no,
      form: r.form,
      items: r.items,
      filed: r.filed,
      url: archiveUrl(cik, r.accession_no, r.primary),
    }))
}

/**
 * A fetcher that answers a submissions feed from the run's first fetch of it, so the
 * obligations reader and this one read each feed once per run.
 */
export function shareFeeds(fetcher: SourceFetcher): SourceFetcher {
  const feeds = new Map<string, Promise<FetchOutcome>>()
  return (source) => {
    if (!source.url.startsWith('https://data.sec.gov/submissions/CIK')) return fetcher(source)
    const hit = feeds.get(source.url)
    if (hit) return hit
    const out = fetcher(source)
    feeds.set(source.url, out)
    return out
  }
}

export interface RaiseDeps {
  raw: RawStore
  fetcher: SourceFetcher
  now: Date
  /** Override the per-run cap (tests, a local backfill). */
  filingsPerRun?: number
  /** Read every company's feed this run, not one group's (tests, a local backfill). */
  allFeeds?: boolean
}

export interface RaiseReadReport {
  feeds: string[]
  found: number
  read: { accession_no: string; ticker: string; status: string; raises: number; notes: number }[]
  alerts: number
  unsearched: string[]
  rate_limited: boolean
}

async function fetchOrThrow(deps: RaiseDeps, source_id: string, url: string, ext: string) {
  const res = await deps.fetcher({ source_id, url, ext })
  if (!res.ok && res.status === 429) throw new RateLimited()
  return res
}

async function addCandidates(
  db: PipelineDb,
  issuer: CreditIssuer,
  found: readonly RaiseCandidate[],
  now: string,
): Promise<number> {
  let added = 0
  for (const f of found) {
    const rows = await db
      .insert(tables.raiseFilings)
      .values({
        accession_no: f.accession_no,
        cik: String(Number(issuer.cik)),
        ticker: issuer.ticker,
        form: f.form,
        items: f.items,
        filed: f.filed,
        status: 'pending',
        detail: null,
        raises: 0,
        notes: 0,
        raw_key: null,
        source_url: f.url,
        fetched_at: now,
      })
      .onConflictDoNothing()
      .returning({ id: tables.raiseFilings.accession_no })
    added += rows.length
  }
  return added
}

async function discover(db: PipelineDb, deps: RaiseDeps, issuer: CreditIssuer): Promise<number> {
  const now = deps.now.toISOString()
  const res = await fetchOrThrow(
    deps,
    `credit-submissions-${issuer.ticker.toLowerCase()}`,
    submissionsUrl(issuer.cik),
    'json',
  )
  if (!res.ok) throw new Error(`${issuer.ticker} submissions: ${res.detail}`)
  let added = await addCandidates(
    db,
    issuer,
    raiseCandidates(feedRows(res.text, issuer.cik), issuer.cik, RAISES_SINCE),
    now,
  )
  for (const page of feedPages(res.text)) {
    if (page.filing_to < RAISES_SINCE) continue
    const [seen] = await db
      .select({ name: tables.raiseFeedPages.name })
      .from(tables.raiseFeedPages)
      .where(eq(tables.raiseFeedPages.name, page.name))
    if (seen) continue
    const older = await fetchOrThrow(
      deps,
      `credit-submissions-page-${issuer.ticker.toLowerCase()}`,
      feedPageUrl(page.name),
      'json',
    )
    if (!older.ok) throw new Error(`${issuer.ticker} ${page.name}: ${older.detail}`)
    const found = raiseCandidates(pageRows(older.text), issuer.cik, RAISES_SINCE)
    added += await addCandidates(db, issuer, found, now)
    await db
      .insert(tables.raiseFeedPages)
      .values({
        name: page.name,
        cik: String(Number(issuer.cik)),
        filing_from: page.filing_from,
        filing_to: page.filing_to,
        filings: found.length,
        read_at: now,
      })
      .onConflictDoNothing()
  }
  return added
}

type FilingRow = typeof tables.raiseFilings.$inferSelect

async function dueFilings(db: PipelineDb, limit: number, now: Date): Promise<FilingRow[]> {
  const retryBefore = new Date(now.getTime() - FAILED_RETRY_MS).toISOString()
  return db
    .select()
    .from(tables.raiseFilings)
    .where(
      or(
        eq(tables.raiseFilings.status, 'pending'),
        and(
          eq(tables.raiseFilings.status, 'failed'),
          lt(tables.raiseFilings.fetched_at, retryBefore),
        ),
      ),
    )
    .orderBy(desc(tables.raiseFilings.filed))
    .limit(limit)
}

async function mark(
  db: PipelineDb,
  f: FilingRow,
  status: string,
  fetched_at: string,
  extra: { detail?: string | null; raw_key?: string | null; raises?: number; notes?: number } = {},
) {
  await db
    .update(tables.raiseFilings)
    .set({
      status,
      fetched_at,
      detail: extra.detail ?? null,
      raw_key: extra.raw_key ?? f.raw_key,
      raises: extra.raises ?? 0,
      notes: extra.notes ?? 0,
    })
    .where(eq(tables.raiseFilings.accession_no, f.accession_no))
}

/**
 * Straight notes a closing 8-K states, as a deal with basis closing-8k: the notes a 144A
 * issuer closed without a pricing release saying "priced" (CoreWeave's dollar and euro
 * notes of June 2026). A note already stored from a release of the same deal is left out.
 */
async function writeClosingNotes(
  db: PipelineDb,
  f: FilingRow,
  date: string,
  notes: readonly ReleaseNote[],
  src: { raw_key: string; source_url: string },
  now: string,
): Promise<number> {
  const fresh: ReleaseNote[] = []
  for (const n of notes) if (!(await sameDeal(db, f.cik, date, n))) fresh.push(n)
  if (fresh.length === 0) return 0
  const issuer = ISSUER_BY_CIK.get(f.cik)
  const id = `${f.accession_no}:closing`
  await db
    .insert(tables.debtOfferings)
    .values({
      id,
      cik: f.cik,
      ticker: issuer?.ticker ?? f.ticker,
      issuer: issuer?.name ?? f.ticker,
      accession_no: f.accession_no,
      form: f.form,
      filed: f.filed,
      trade_date: date,
      settlement_date: date,
      basis: 'closing-8k',
      scope: 'tracked',
      moodys: null,
      moodys_outlook: null,
      sp: null,
      sp_outlook: null,
      fitch: null,
      fitch_outlook: null,
      rating_notch: null,
      ratings_text: null,
      raw_key: src.raw_key,
      first_seen_at: now,
      source_url: src.source_url,
      fetched_at: now,
    })
    .onConflictDoNothing()
  for (const [i, n] of fresh.entries()) {
    await db
      .insert(tables.debtTranches)
      .values({
        id: `${id}#${i + 1}`,
        offering_id: id,
        cik: f.cik,
        ticker: issuer?.ticker ?? f.ticker,
        trade_date: date,
        label: n.label,
        currency: n.currency,
        principal: n.principal,
        maturity: n.maturity,
        maturity_precision: n.maturity_precision,
        tenor_years: n.tenor_years,
        coupon: n.coupon,
        rate_type: 'fixed',
        price_to_public: n.price_to_public,
        benchmark: null,
        benchmark_kind: null,
        benchmark_yield: null,
        spread_bp: null,
        yield: null,
        spread_basis: null,
        check: 'unchecked',
        cusip: null,
        quote: n.quote,
        source_url: src.source_url,
        fetched_at: now,
      })
      .onConflictDoNothing()
  }
  return fresh.length
}

/** A 6-K's press releases (its EX-99 exhibits) joined, at most this many. */
const EXHIBITS_READ = 3

/** A 6-K's terms: the exhibits its index lists, joined; the cover when it lists none. */
async function foreignReport(
  deps: RaiseDeps,
  f: FilingRow,
  cover: { html: string; text: string },
): Promise<{ html: string; text: string; url: string } | { failed: string }> {
  const index = await fetchOrThrow(
    deps,
    `credit-raise-index-${f.accession_no}`,
    archiveUrl(f.cik, f.accession_no, `${f.accession_no}-index.htm`),
    'html',
  )
  if (!index.ok) return { failed: index.detail }
  const names = indexExhibits(index.text).slice(0, EXHIBITS_READ)
  if (names.length === 0) return { ...cover, url: f.source_url }
  const html: string[] = []
  for (const name of names) {
    const doc = await fetchOrThrow(
      deps,
      `credit-raise-${f.accession_no}`,
      archiveUrl(f.cik, f.accession_no, name),
      'html',
    )
    if (!doc.ok) return { failed: `${name}: ${doc.detail}` }
    html.push(doc.text)
  }
  return {
    html: html.join('\n<hr/>\n'),
    text: html.map(filingText).join('\n\n'),
    url: archiveUrl(f.cik, f.accession_no, names[0]!),
  }
}

/**
 * The document a filing's terms are in: its primary document, the prospectus where that is
 * a fee exhibit, or a 6-K's exhibits.
 */
async function documentOf(
  deps: RaiseDeps,
  f: FilingRow,
): Promise<{ html: string; text: string; url: string } | { failed: string }> {
  const res = await fetchOrThrow(deps, `credit-raise-${f.accession_no}`, f.source_url, 'html')
  if (!res.ok) return { failed: res.detail }
  const text = filingText(res.text)
  if (f.form === '6-K') return foreignReport(deps, f, { html: res.text, text })
  if (!PROSPECTUSES.has(f.form) || !isFeeExhibit(text)) {
    return { html: res.text, text, url: f.source_url }
  }
  const index = await fetchOrThrow(
    deps,
    `credit-raise-index-${f.accession_no}`,
    archiveUrl(f.cik, f.accession_no, `${f.accession_no}-index.htm`),
    'html',
  )
  if (!index.ok) return { failed: index.detail }
  const name = indexDocument(index.text, f.form)
  if (!name) return { failed: `the filing index lists no ${f.form} document` }
  const url = archiveUrl(f.cik, f.accession_no, name)
  const doc = await fetchOrThrow(deps, `credit-raise-${f.accession_no}`, url, 'html')
  if (!doc.ok) return { failed: doc.detail }
  return { html: doc.text, text: filingText(doc.text), url }
}

/** Reads one filing; returns its new status and what it wrote. */
async function readFiling(
  db: PipelineDb,
  deps: RaiseDeps,
  f: FilingRow,
): Promise<{ status: string; raises: string[]; notes: number }> {
  const now = deps.now.toISOString()
  const doc = await documentOf(deps, f)
  if ('failed' in doc) {
    await mark(db, f, 'failed', now, { detail: doc.failed })
    return { status: 'failed', raises: [], notes: 0 }
  }
  const read: RaiseRead =
    f.form === '8-K'
      ? parseCurrentReport(doc.text, f.filed)
      : f.form === '6-K'
        ? parseForeignReport(doc.text, f.filed)
        : parseProspectus(doc.text, f.filed)
  const key = `credit/raises/${f.cik}/${f.accession_no}.htm`
  const src = { raw_key: key, source_url: doc.url }
  const source = { cik: f.cik, accession_no: f.accession_no, form: f.form, filed: f.filed, ...src }
  if (read.verdict === 'not-a-raise') {
    // A re-read may rule out a filing an older reader took for a raise: its rows go.
    await insertRaises(db, source, [], now)
    await mark(db, f, 'not-a-raise', now, { detail: read.detail })
    return { status: 'not-a-raise', raises: [], notes: 0 }
  }
  await deps.raw.put(key, doc.html, 'text/html')
  if (read.verdict === 'unread') {
    await insertRaises(db, source, [], now)
    await mark(db, f, 'unread', now, { detail: read.detail, raw_key: key })
    return { status: 'unread', raises: [], notes: 0 }
  }
  const notes = read.notes.length
    ? await writeClosingNotes(db, f, closingDate(doc.text, f.filed), read.notes, src, now)
    : 0
  const raises = await insertRaises(db, source, read.raises, now)
  await mark(db, f, 'read', now, {
    raw_key: key,
    raises: read.raises.length,
    notes: read.notes.length,
  })
  return { status: 'read', raises, notes }
}

/** A closing's date: the first date its items state (as parseCurrentReport dates it), else the day it was filed. */
function closingDate(text: string, filed: string): string {
  const start = Math.max(0, text.search(/Item\s+1\.01|Item\s+2\.03|Item\s+3\.02/i))
  return firstDate(text.slice(start, start + 600)) ?? filed
}

export async function runRaiseReads(db: PipelineDb, deps: RaiseDeps): Promise<RaiseReadReport> {
  const report: RaiseReadReport = {
    feeds: [],
    found: 0,
    read: [],
    alerts: 0,
    unsearched: [],
    rate_limited: false,
  }
  const now = deps.now.toISOString()
  // Rows stored before the deal-level keys (or by a reader since changed) join their deals.
  await rekeyRaises(db)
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
    for (const f of await dueFilings(db, deps.filingsPerRun ?? RAISE_FILINGS_PER_RUN, deps.now)) {
      try {
        const r = await readFiling(db, deps, f)
        report.read.push({
          accession_no: f.accession_no,
          ticker: f.ticker,
          status: r.status,
          raises: r.raises.length,
          notes: r.notes,
        })
        fresh.push(...r.raises)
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
          raises: 0,
          notes: 0,
        })
      }
    }
    report.alerts = await writeRaiseAlerts(db, { now: deps.now, ids: fresh })
  } catch (error) {
    if (!(error instanceof RateLimited)) throw error
    report.rate_limited = true
    await recordOpsEvent(db, {
      kind: KIND_READ_FAILED,
      detail: 'SEC answered 429; the rest of this run’s raise reads wait for the next run',
    })
  }
  return report
}
