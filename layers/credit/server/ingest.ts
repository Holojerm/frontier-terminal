// One run of the credit reader (task credit:read, hourly). In order:
//   1. The Treasury par curve: this year's file when it is behind, and one missing
//      earlier year from 2018 (treasury.ts parses it).
//   2. Discovery: EDGAR full-text search lists every Form FWP the tracked term-sheet
//      issuers filed, and the 8-K and 6-K press-release exhibits of the tracked 144A
//      issuers that speak of notes, since a fortnight before the newest one stored (and,
//      for a subsidiary's "has priced" release, since 2018).
//      The sweep (sweep.ts) adds one month of every other issuer's term sheets.
//   3. Reads: the newest pending documents, tracked before sweep, each stored in R2,
//      parsed, and written as a deal and its tranches, or marked unparsed, not-debt or
//      a duplicate (a co-registrant's copy of a term sheet already read).
//      A release's convertible notes go to the capital-raises record (raise-store.ts).
//   4. Derived spreads for the 8-K notes, once the curve covers their trade date.
//   5. The new-issue alert for the tracked deals just read (alerts.ts), and the raise
//      alert for the convertibles (raise-alerts.ts).
// On a SEC 429 the run stops and spools one ops event.

import { and, desc, eq, inArray, isNull, lt, max, or } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import { recordOpsEvent } from '#server/utils/ops'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { writeNewIssueAlerts } from './alerts'
import { CREDIT_ISSUERS, ISSUER_BY_CIK } from './issuers'
import { parsePricingRelease } from './parse/pricing-release'
import { releaseRaises } from './parse/raises'
import { writeRaiseAlerts } from './raise-alerts'
import { insertRaises, sameDeal } from './raise-store'
import { parseTermSheet } from './parse/term-sheet'
import { filingText } from './parse/text'
import { parCurveOn, readTreasuryYears } from './treasury'
import {
  addPending,
  creditFilerName,
  HISTORY_FROM,
  RateLimited,
  RELEASE_PHRASES,
  searchAll,
  searchUrl,
  type CreditDeps,
  type DocKind,
  type Scope,
} from './search'
import { utcDay } from '#layers/core/shared/utils/dates'
import { sweepMonth } from './sweep'

export const KIND_READ_FAILED = 'credit_read_failed'

/** Documents read a run, tracked issuers' first. */
export const TRACKED_DOCS_PER_RUN = 20
export const SWEEP_DOCS_PER_RUN = 30
/** A failed read is tried again after this long. */
export const FAILED_RETRY_MS = 86_400_000
/** Discovery searches from this long before the newest document stored. */
const OVERLAP_MS = 14 * 86_400_000
export interface CreditReadReport {
  curve_years: number[]
  found: { tracked: number; sweep: number }
  swept_month: string | null
  read: { document_id: string; scope: Scope; status: string; tranches: number }[]
  derived: number
  /** Convertibles a release priced, written to capital_raises. */
  raises: number
  alerts: number
  unsearched: string[]
  rate_limited: boolean
}

async function discoverTracked(db: PipelineDb, deps: CreditDeps, kind: DocKind): Promise<number> {
  const issuers = CREDIT_ISSUERS.filter((i) => i.filings === kind)
  const [newest] = await db
    .select({ filed: max(tables.creditDocuments.filed) })
    .from(tables.creditDocuments)
    .where(and(eq(tables.creditDocuments.kind, kind), eq(tables.creditDocuments.scope, 'tracked')))
  const startdt = newest?.filed
    ? utcDay(Date.parse(`${newest.filed}T00:00:00Z`) - OVERLAP_MS)
    : HISTORY_FROM
  const enddt = utcDay(deps.now.getTime())
  const ciks = issuers.map((i) => i.cik)
  const tracked = (cik: string) => ISSUER_BY_CIK.has(cik)
  const { docs } = await searchAll(
    deps.fetcher,
    `credit-search-${kind}`,
    (from) => searchUrl(kind, ciks, startdt, enddt, from),
    kind,
    tracked,
  )
  if (kind === 'pricing-release') {
    // From 2018 every run: the window above starts at the newest release stored, so it
    // would never reach back to the subsidiaries' deals the first phrase missed, and the
    // whole answer is one page.
    const priced = await searchAll(
      deps.fetcher,
      `credit-search-${kind}-priced`,
      (from) => searchUrl(kind, ciks, HISTORY_FROM, enddt, from, RELEASE_PHRASES[1]),
      kind,
      tracked,
    )
    docs.push(...priced.docs.filter((d) => !docs.some((x) => x.document_id === d.document_id)))
  }
  return addPending(
    db,
    docs.filter((d) => tracked(d.cik)),
    kind,
    'tracked',
    deps.now.toISOString(),
  )
}

/** The documents due a read this run: pending first, then failures past their retry. */
async function dueDocuments(db: PipelineDb, scope: Scope, limit: number, now: Date) {
  const retryBefore = new Date(now.getTime() - FAILED_RETRY_MS).toISOString()
  return db
    .select()
    .from(tables.creditDocuments)
    .where(
      and(
        eq(tables.creditDocuments.scope, scope),
        or(
          eq(tables.creditDocuments.status, 'pending'),
          and(
            eq(tables.creditDocuments.status, 'failed'),
            lt(tables.creditDocuments.fetched_at, retryBefore),
          ),
        ),
      ),
    )
    .orderBy(desc(tables.creditDocuments.filed))
    .limit(limit)
}

const rawKey = (documentId: string) => `credit/${documentId.replace(':', '/')}`

type DocumentRow = typeof tables.creditDocuments.$inferSelect

/** Whether a deal with the same trade date and a matching tranche is already stored. */
async function isDuplicate(
  db: PipelineDb,
  trade_date: string,
  tranches: readonly { maturity: string; coupon: number | null; principal: number | null }[],
): Promise<boolean> {
  for (const t of tranches) {
    const [hit] = await db
      .select({ id: tables.debtTranches.id })
      .from(tables.debtTranches)
      .where(
        and(
          eq(tables.debtTranches.trade_date, trade_date),
          eq(tables.debtTranches.maturity, t.maturity),
          t.coupon === null
            ? isNull(tables.debtTranches.coupon)
            : eq(tables.debtTranches.coupon, t.coupon),
          t.principal === null
            ? isNull(tables.debtTranches.principal)
            : eq(tables.debtTranches.principal, t.principal),
        ),
      )
      .limit(1)
    if (hit) return true
  }
  return false
}

async function markDocument(
  db: PipelineDb,
  doc: DocumentRow,
  status: string,
  fetched_at: string,
  extra: { detail?: string | null; raw_key?: string | null; tranches?: number } = {},
) {
  await db
    .update(tables.creditDocuments)
    .set({
      status,
      fetched_at,
      detail: extra.detail ?? null,
      raw_key: extra.raw_key ?? doc.raw_key,
      tranches: extra.tranches ?? 0,
    })
    .where(eq(tables.creditDocuments.document_id, doc.document_id))
}

/** Reads one document; returns its new status and tranche count. */
async function readDocument(
  db: PipelineDb,
  deps: CreditDeps,
  doc: DocumentRow,
): Promise<{ status: string; tranches: number; raises?: string[] }> {
  const now = deps.now.toISOString()
  const res = await deps.fetcher({
    source_id: `credit-${doc.accession_no}`,
    url: doc.source_url,
    ext: 'html',
  })
  if (!res.ok) {
    if (res.status === 429) throw new RateLimited()
    await markDocument(db, doc, 'failed', now, { detail: res.detail })
    return { status: 'failed', tranches: 0 }
  }
  const key = rawKey(doc.document_id)
  await deps.raw.put(key, res.text, 'text/html')
  const text = filingText(res.text)
  const issuer = ISSUER_BY_CIK.get(doc.cik)
  const ticker = doc.scope === 'tracked' ? (issuer?.ticker ?? null) : null
  const base = {
    cik: doc.cik,
    ticker,
    issuer: issuer?.name ?? creditFilerName(doc.filer),
    accession_no: doc.accession_no,
    form: doc.form,
    filed: doc.filed,
    scope: doc.scope,
    raw_key: key,
    first_seen_at: now,
    source_url: doc.source_url,
    fetched_at: now,
  }

  if (doc.kind === 'term-sheet') {
    const sheet = parseTermSheet(text, doc.filed)
    if (!sheet) {
      await markDocument(db, doc, 'unparsed', now, { raw_key: key, detail: 'no tranche read' })
      return { status: 'unparsed', tranches: 0 }
    }
    if (await isDuplicate(db, sheet.trade_date, sheet.tranches)) {
      await markDocument(db, doc, 'duplicate', now, { raw_key: key })
      return { status: 'duplicate', tranches: 0 }
    }
    const r = sheet.ratings
    await db
      .insert(tables.debtOfferings)
      .values({
        ...base,
        id: doc.document_id,
        trade_date: sheet.trade_date,
        settlement_date: sheet.settlement_date,
        basis: 'term-sheet',
        moodys: r.moodys,
        moodys_outlook: r.moodys_outlook,
        sp: r.sp,
        sp_outlook: r.sp_outlook,
        fitch: r.fitch,
        fitch_outlook: r.fitch_outlook,
        rating_notch: r.notch,
        ratings_text: r.text,
      })
      .onConflictDoNothing()
    const rows = sheet.tranches.map((t, i) => ({
      id: `${doc.document_id}#${i + 1}`,
      offering_id: doc.document_id,
      cik: doc.cik,
      ticker,
      trade_date: sheet.trade_date,
      label: t.label,
      currency: t.currency,
      principal: t.principal,
      maturity: t.maturity,
      maturity_precision: 'day',
      tenor_years: t.tenor_years,
      coupon: t.coupon,
      rate_type: t.rate_type,
      price_to_public: t.price_to_public,
      benchmark: t.benchmark,
      benchmark_kind: t.benchmark_kind,
      benchmark_yield: t.benchmark_yield,
      spread_bp: t.spread_bp,
      yield: t.yield,
      spread_basis: t.spread_bp === null ? null : 'stated',
      check: t.check,
      cusip: t.cusip,
      quote: t.quote,
      source_url: doc.source_url,
      fetched_at: now,
    }))
    for (const row of rows) await db.insert(tables.debtTranches).values(row).onConflictDoNothing()
    await markDocument(db, doc, 'read', now, { raw_key: key, tranches: rows.length })
    return { status: 'read', tranches: rows.length }
  }

  const release = parsePricingRelease(text, doc.filed)
  // A tracked issuer's convertibles: a raise, not a spread (their coupon prices the option).
  const raises =
    doc.scope === 'tracked' && release.convertible_notes.length
      ? await insertRaises(
          db,
          {
            cik: doc.cik,
            accession_no: doc.accession_no,
            form: doc.form,
            filed: doc.filed,
            raw_key: key,
            source_url: doc.source_url,
          },
          releaseRaises(text, release.trade_date, release.convertible_notes),
          now,
        )
      : []
  if (release.notes.length === 0) {
    const detail = release.convertibles
      ? `${release.convertibles} convertible, in capital_raises`
      : null
    await markDocument(db, doc, 'not-debt', now, { raw_key: key, detail })
    return { status: 'not-debt', tranches: 0, raises }
  }
  // Stored already from this release's twin, or from the deal's closing 8-K.
  const closed = await Promise.all(
    release.notes.map((n) => sameDeal(db, doc.cik, release.trade_date, n)),
  )
  if (
    (await isDuplicate(db, release.trade_date, release.notes)) ||
    (doc.scope === 'tracked' && closed.every(Boolean))
  ) {
    await markDocument(db, doc, 'duplicate', now, { raw_key: key })
    return { status: 'duplicate', tranches: 0 }
  }
  await db
    .insert(tables.debtOfferings)
    .values({
      ...base,
      id: doc.document_id,
      trade_date: release.trade_date,
      settlement_date: null,
      basis: 'pricing-release',
      moodys: null,
      moodys_outlook: null,
      sp: null,
      sp_outlook: null,
      fitch: null,
      fitch_outlook: null,
      rating_notch: null,
      ratings_text: null,
    })
    .onConflictDoNothing()
  const rows = release.notes.map((n, i) => ({
    id: `${doc.document_id}#${i + 1}`,
    offering_id: doc.document_id,
    cik: doc.cik,
    ticker,
    trade_date: release.trade_date,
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
    source_url: doc.source_url,
    fetched_at: now,
  }))
  for (const row of rows) await db.insert(tables.debtTranches).values(row).onConflictDoNothing()
  await markDocument(db, doc, 'read', now, { raw_key: key, tranches: rows.length })
  return { status: 'read', tranches: rows.length, raises }
}

/**
 * The 8-K notes' spread over Treasuries, once the curve covers their trade date: the
 * coupon less the par yield at the note's tenor. Only for a USD note that is not an
 * add-on, not amortizing, and was sold at par or at a price the release doesn't state;
 * anything else keeps a null spread, since its coupon isn't its yield at that tenor.
 */
export async function fillDerivedSpreads(db: PipelineDb): Promise<number> {
  const open = await db
    .select({
      id: tables.debtTranches.id,
      trade_date: tables.debtTranches.trade_date,
      coupon: tables.debtTranches.coupon,
      tenor_years: tables.debtTranches.tenor_years,
      price: tables.debtTranches.price_to_public,
      label: tables.debtTranches.label,
      quote: tables.debtTranches.quote,
    })
    .from(tables.debtTranches)
    .innerJoin(tables.debtOfferings, eq(tables.debtOfferings.id, tables.debtTranches.offering_id))
    .where(
      and(
        inArray(tables.debtOfferings.basis, ['pricing-release', 'closing-8k']),
        eq(tables.debtTranches.currency, 'USD'),
        eq(tables.debtTranches.rate_type, 'fixed'),
        isNull(tables.debtTranches.spread_basis),
      ),
    )
  let filled = 0
  for (const t of open) {
    if (t.coupon === null) continue
    if (t.price !== null && t.price !== 100) continue
    if (/\badditional\b/i.test(t.quote)) continue
    if (/\bamortizing\b/.test(t.label)) continue
    const curve = await parCurveOn(db, t.trade_date)
    if (!curve) continue
    const par = curve.at(t.tenor_years)
    if (par === null) continue
    await db
      .update(tables.debtTranches)
      .set({
        benchmark: `Treasury par curve, ${curve.date}`,
        benchmark_kind: 'treasury',
        benchmark_yield: par,
        spread_bp: Math.round((t.coupon - par) * 100),
        spread_basis: 'derived',
      })
      .where(eq(tables.debtTranches.id, t.id))
    filled++
  }
  return filled
}

export async function runCreditReads(db: PipelineDb, deps: CreditDeps): Promise<CreditReadReport> {
  const report: CreditReadReport = {
    curve_years: [],
    found: { tracked: 0, sweep: 0 },
    swept_month: null,
    read: [],
    derived: 0,
    raises: 0,
    alerts: 0,
    unsearched: [],
    rate_limited: false,
  }
  const now = deps.now.toISOString()
  try {
    try {
      report.curve_years = await readTreasuryYears(db, deps)
    } catch (error) {
      report.unsearched.push(`treasury: ${String(error)}`)
    }

    for (const kind of ['term-sheet', 'pricing-release'] as const) {
      try {
        report.found.tracked += await discoverTracked(db, deps, kind)
      } catch (error) {
        if (error instanceof RateLimited) throw error
        report.unsearched.push(`${kind}: ${String(error)}`)
      }
    }
    if (deps.sweep !== false) {
      try {
        const swept = await sweepMonth(db, deps)
        report.swept_month = swept.month
        report.found.sweep = swept.added
      } catch (error) {
        if (error instanceof RateLimited) throw error
        report.unsearched.push(`sweep: ${String(error)}`)
      }
    }

    const fresh: string[] = []
    const freshRaises: string[] = []
    for (const [scope, limit] of [
      ['tracked', deps.trackedPerRun ?? TRACKED_DOCS_PER_RUN],
      ['sweep', deps.sweepPerRun ?? SWEEP_DOCS_PER_RUN],
    ] as const) {
      for (const doc of await dueDocuments(db, scope, limit, deps.now)) {
        try {
          const { raises = [], ...r } = await readDocument(db, deps, doc)
          report.read.push({ document_id: doc.document_id, scope, ...r })
          freshRaises.push(...raises)
          if (scope === 'tracked' && r.status === 'read') fresh.push(doc.document_id)
        } catch (error) {
          if (error instanceof RateLimited) throw error
          await markDocument(db, doc, 'failed', now, { detail: String(error) })
          await recordOpsEvent(db, {
            kind: KIND_READ_FAILED,
            detail: `${doc.document_id}: ${String(error)}`,
          })
          report.read.push({ document_id: doc.document_id, scope, status: 'failed', tranches: 0 })
        }
      }
    }

    report.derived = await fillDerivedSpreads(db)
    report.raises = freshRaises.length
    report.alerts =
      (await writeNewIssueAlerts(db, { now: deps.now, offeringIds: fresh })) +
      (await writeRaiseAlerts(db, { now: deps.now, ids: freshRaises }))
  } catch (error) {
    if (!(error instanceof RateLimited)) throw error
    report.rate_limited = true
    await recordOpsEvent(db, {
      kind: KIND_READ_FAILED,
      detail: 'SEC answered 429; the rest of this run’s credit reads wait for the next run',
    })
  }
  return report
}
