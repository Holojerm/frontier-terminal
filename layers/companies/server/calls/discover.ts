// Keeps the list of company-hosted call documents current without a hand edit.
//
// A call is known from EDGAR: the reader stores the exhibits of each earnings
// filing with the quarter it reported. A company that has posted a transcript,
// remarks or a replay for a recent call is expected to post the next, so a
// quarter with exhibits and no hosted document is an open call. For the
// companies in finders.ts the reader looks at one page a day until the file is
// on it, and stores it as a pending call_documents row beside the hand list's.
// For the others, and for any call still without a document after
// FLAG_AFTER_DAYS, one ops event says so, once per call.
//
// The read log (filed_fact_reads) holds one `call-discover` row per call looked
// for, and one `call-missing` row per call flagged.

import { and, eq, gte, inArray, ne, sql } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import { CALL_COMPANIES, CALL_TICKERS } from './curated'
import { hostedRow, insertHosted } from './documents'
import {
  CALL_FINDERS,
  fileKey,
  fillCall,
  readFinderPage,
  type CallFinder,
  type SoughtCall,
} from './finders'
import type { CallDeps } from './ingest'
import { daysBetween, periodLabel, reportedQuarter } from './periods'

export const KIND_CALL_DOCUMENT_MISSING = 'call_document_missing'

/** A call is looked for from the day after its release was filed, for this many days. */
export const LOOK_DAYS = 45
/** A call still without a document this many days after its release is flagged. */
export const FLAG_AFTER_DAYS = 10
/** A company with a hosted document for a call in this many days is expected to post the next. */
const EXPECTED_WITHIN_DAYS = 460
/** A quarter that ended this long ago with no earnings filing held is flagged too. */
export const NO_FILING_AFTER_DAYS = 75
/** A page is read at most once in this long. */
const RECHECK_AFTER_MS = 20 * 3_600_000
const PAGE_MAX_BYTES = 4 * 1024 * 1024

const shiftDay = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

interface QuarterState {
  ticker: string
  fiscal_year: number
  fiscal_quarter: number
  /** The newest earnings filing held for the quarter. */
  filed: string | null
  /** Documents held from the company's own hosts. */
  hosted: number
}

/** What is held for each company's recent quarters, read off the (ticker, call_date) index. */
async function quarterStates(db: PipelineDb, since: string): Promise<QuarterState[]> {
  const d = tables.callDocuments
  return db
    .select({
      ticker: d.ticker,
      fiscal_year: d.fiscal_year,
      fiscal_quarter: d.fiscal_quarter,
      filed: sql<string | null>`max(case when ${d.kind} = 'exhibit' then ${d.call_date} end)`,
      // IREN's one transcript is an EDGAR exhibit the hand list names: not a file it hosts.
      hosted: sql<number>`sum(case when ${d.kind} <> 'exhibit' and ${d.url} not like 'https://www.sec.gov/%' then 1 else 0 end)`,
    })
    .from(d)
    .where(and(inArray(d.ticker, CALL_TICKERS), gte(d.call_date, since)))
    .groupBy(d.ticker, d.fiscal_year, d.fiscal_quarter)
}

const readId = (read: string, s: Pick<QuarterState, 'ticker' | 'fiscal_year' | 'fiscal_quarter'>) =>
  contentHash({ read, ticker: s.ticker, fiscal_year: s.fiscal_year, quarter: s.fiscal_quarter })

async function fetchPage(
  url: string,
  deps: Pick<CallDeps, 'fetch' | 'userAgent'>,
): Promise<{ ok: true; html: string } | { ok: false; detail: string }> {
  const ua = deps.userAgent(url)
  if (!ua) return { ok: false, detail: 'no user agent for host' }
  try {
    const res = await (deps.fetch ?? globalThis.fetch)(url, {
      headers: { 'User-Agent': ua, Accept: 'text/html,*/*' },
      signal: AbortSignal.timeout(30_000),
    })
    if (!res.ok) return { ok: false, detail: `HTTP ${res.status}` }
    const bytes = new Uint8Array(await res.arrayBuffer())
    if (bytes.byteLength > PAGE_MAX_BYTES)
      return { ok: false, detail: `page exceeds ${PAGE_MAX_BYTES} bytes` }
    return { ok: true, html: new TextDecoder().decode(bytes) }
  } catch (error) {
    return { ok: false, detail: `fetch threw: ${String(error)}` }
  }
}

/** One look at a finder's page for one call: the files stored, and what the page showed. */
async function lookFor(
  db: PipelineDb,
  deps: Pick<CallDeps, 'fetch' | 'userAgent' | 'now'>,
  s: QuarterState & { filed: string },
  finder: CallFinder,
): Promise<{ found: number; note: string }> {
  const at = deps.now.toISOString()
  const call: SoughtCall = {
    fiscal_year: s.fiscal_year,
    quarter: s.fiscal_quarter,
    filed: s.filed,
  }
  const pageUrl = fillCall(finder.page, call)
  const page = await fetchPage(pageUrl, deps)
  let found: string[] = []
  let note: string
  if (page.ok) {
    const held = await db
      .select({ url: tables.callDocuments.url })
      .from(tables.callDocuments)
      .where(
        and(eq(tables.callDocuments.ticker, s.ticker), ne(tables.callDocuments.kind, 'exhibit')),
      )
    const reading = readFinderPage(
      page.html,
      finder,
      call,
      new Set(held.map((h) => fileKey(h.url))),
    )
    found = reading.found
    note = reading.note
    await insertHosted(
      db,
      found.map((url) =>
        hostedRow(
          {
            ticker: s.ticker,
            call_date: s.filed,
            kind: finder.kind,
            url,
            page_url: pageUrl,
            produced_by: null,
          },
          at,
        ),
      ),
    )
  } else note = page.detail
  await db
    .insert(tables.filedFactReads)
    .values({
      id: readId('call-discover', s),
      ticker: s.ticker,
      kind: 'call-discover',
      accession_no: null,
      status: found.length ? 'ok' : page.ok ? 'unchanged' : 'failed',
      detail: note.slice(0, 300),
      content_hash: null,
      facts: found.length,
      started_at: at,
      source_url: pageUrl,
    })
    .onConflictDoUpdate({
      target: tables.filedFactReads.id,
      set: {
        status: sql`excluded.status`,
        detail: sql`excluded.detail`,
        facts: sql`excluded.facts`,
        started_at: sql`excluded.started_at`,
      },
    })
  return { found: found.length, note }
}

/** Spool one ops event for a call, the first time only. */
async function flagOnce(
  db: PipelineDb,
  s: Pick<QuarterState, 'ticker' | 'fiscal_year' | 'fiscal_quarter'>,
  detail: string,
  url: string,
  at: string,
): Promise<boolean> {
  const written = await db
    .insert(tables.filedFactReads)
    .values({
      id: readId('call-missing', s),
      ticker: s.ticker,
      kind: 'call-missing',
      accession_no: null,
      status: 'flagged',
      detail: detail.slice(0, 300),
      content_hash: null,
      facts: 0,
      started_at: at,
      source_url: url,
    })
    .onConflictDoNothing()
    .returning({ id: tables.filedFactReads.id })
  if (!written.length) return false
  await recordOpsEvent(db, { kind: KIND_CALL_DOCUMENT_MISSING, detail })
  return true
}

const POSTED: Record<CallFinder['kind'], string> = {
  transcript: 'transcript',
  remarks: 'prepared remarks',
  audio: 'replay',
}

/**
 * Step 2c: find the document of each open call on its company's page, and flag
 * the calls that have gone FLAG_AFTER_DAYS without one.
 */
export async function discoverHosted(
  db: PipelineDb,
  deps: Pick<CallDeps, 'fetch' | 'userAgent' | 'now'>,
  maxPages: number,
): Promise<{ found: number; missing: number }> {
  const at = deps.now.toISOString()
  const today = at.slice(0, 10)
  const states = await quarterStates(db, shiftDay(today, -EXPECTED_WITHIN_DAYS))
  const expecting = new Set(states.filter((s) => s.hosted > 0).map((s) => s.ticker))
  const open = states
    .filter(
      (s): s is QuarterState & { filed: string } =>
        expecting.has(s.ticker) &&
        s.filed !== null &&
        s.hosted === 0 &&
        s.filed < today &&
        daysBetween(s.filed, today) <= LOOK_DAYS,
    )
    .sort((a, b) => b.filed.localeCompare(a.filed) || a.ticker.localeCompare(b.ticker))

  const looked = new Map<string, { started_at: string; detail: string | null }>()
  const ids = open.filter((s) => CALL_FINDERS[s.ticker]).map((s) => readId('call-discover', s))
  for (const part of chunk(ids, D1_MAX_BOUND_PARAMS - 1)) {
    const rows = await db
      .select({
        id: tables.filedFactReads.id,
        started_at: tables.filedFactReads.started_at,
        detail: tables.filedFactReads.detail,
      })
      .from(tables.filedFactReads)
      .where(inArray(tables.filedFactReads.id, part))
    for (const r of rows) looked.set(r.id, r)
  }

  const recheckBefore = new Date(deps.now.getTime() - RECHECK_AFTER_MS).toISOString()
  let found = 0
  let missing = 0
  let pages = 0
  for (const s of open) {
    const c = CALL_COMPANIES.get(s.ticker)
    if (!c) continue
    const finder = CALL_FINDERS[s.ticker]
    const last = looked.get(readId('call-discover', s))
    let note = last?.detail ?? null
    if (finder && pages < maxPages && !(last && last.started_at > recheckBefore)) {
      pages++
      const got = await lookFor(db, deps, s, finder)
      note = got.note
      if (got.found) {
        found += got.found
        continue
      }
    }
    const days = daysBetween(s.filed, today)
    if (days < FLAG_AFTER_DAYS) continue
    const label = periodLabel(c.fy_end_month, {
      fiscal_year: s.fiscal_year,
      quarter: s.fiscal_quarter,
    })
    const how = finder
      ? `The reader looks on ${fillCall(finder.page, { fiscal_year: s.fiscal_year, quarter: s.fiscal_quarter, filed: s.filed })} (last: ${note ?? 'not read yet'}).`
      : 'Its files are added by hand.'
    const what = finder ? POSTED[finder.kind] : 'transcript, remarks or replay'
    const flagged = await flagOnce(
      db,
      s,
      `${s.ticker} ${label}: results were filed ${s.filed} and no ${what} is held ${days} days on. ${how} Add it to curated/earnings-calls.json from ${c.ir_url}`,
      c.ir_url,
      at,
    )
    if (flagged) missing++
  }

  // A quarter long over with nothing held at all: the earnings filing itself was missed.
  const seen = new Set(states.map((s) => `${s.ticker}|${s.fiscal_year}|${s.fiscal_quarter}`))
  for (const ticker of expecting) {
    const c = CALL_COMPANIES.get(ticker)
    if (!c) continue
    const q = reportedQuarter(c.fy_end_month, shiftDay(today, -NO_FILING_AFTER_DAYS + 7))
    if (daysBetween(q.end, today) < NO_FILING_AFTER_DAYS) continue
    if (seen.has(`${ticker}|${q.fiscal_year}|${q.quarter}`)) continue
    const flagged = await flagOnce(
      db,
      { ticker, fiscal_year: q.fiscal_year, fiscal_quarter: q.quarter! },
      `${ticker} ${periodLabel(c.fy_end_month, q)}: the quarter ended ${q.end} and neither an earnings filing nor a call document is held. Check its EDGAR feed (call-submissions reads) and ${c.ir_url}`,
      c.ir_url,
      at,
    )
    if (flagged) missing++
  }
  return { found, missing }
}
