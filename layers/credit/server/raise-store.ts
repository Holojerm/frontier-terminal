// The writes the capital-raises record shares between its two readers: the raises reader
// (raises.ts), which reads closing 8-Ks and prospectus supplements, and the credit reader
// (ingest.ts), whose 8-K pricing releases also price convertibles. Rows are written as each
// filing states them, never merged or deleted for being the same deal: `series_key` ties the
// filings of one deal (a pricing and its closing, a private sale agreed and then closed, the
// same loan in two 8-Ks), so each keeps its source and a reader counts the deal once.

import { and, between, eq, inArray } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { utcDay } from '#layers/core/shared/utils/dates'
import { ISSUER_BY_CIK } from './issuers'
import type { ReleaseNote } from './parse/pricing-release'
import { RAISE_CLASS, type RaiseTerms } from './parse/raises'

/** How far apart the filings of one deal may be dated: a pricing and its closing, a signing and its closing. */
export const SAME_DEAL_DAYS = 45

/**
 * How far two filings' amounts for one deal may differ: a closing may state a size the
 * pricing release rounded ("$3.0 billion" against $2,999,999,785).
 */
const AMOUNT_TOLERANCE = 0.01

/** The fields that decide which rows are one deal. */
export interface SeriesRow {
  id: string
  cik: string
  instrument: string
  event: string
  date: string
  currency: string
  amount: number | null
  shares: number | null
  coupon: number | null
  maturity: string | null
  label: string
  accession_no: string
  series_key: string
  first_seen_at: string
}

/** A row's key until it joins another filing's deal: the row itself. */
export const ownKey = (cik: string, instrument: string, id: string) => `${cik}|${instrument}|${id}`

const near = (a: number | null, b: number | null) =>
  a !== null &&
  b !== null &&
  Math.abs(a - b) <= AMOUNT_TOLERANCE * Math.max(Math.abs(a), Math.abs(b))
const days = (a: string, b: string) =>
  Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000
/** priced and signed are a deal agreed; closed is the money in; a program is its own. */
const stage = (event: string) =>
  event === 'closed' ? 'closed' : event === 'program' ? 'program' : 'agreed'
const seriesLetter = (label: string) => /\bSeries ([A-Z]{1,2}\d*)\b/.exec(label)?.[1] ?? null
const facilityKinds = (label: string) =>
  new Set(label.toLowerCase().match(/revolving|delayed draw|term loan|bridge/g) ?? [])

/**
 * Whether two rows state the terms of the same raise. A convertible is its coupon and
 * maturity year; a preferred its series letter and dividend rate; a loan its size, unless the
 * two name different kinds of facility; anything else its size.
 */
function sameTerms(a: SeriesRow, b: SeriesRow): boolean {
  if (a.cik !== b.cik || a.instrument !== b.instrument || a.currency !== b.currency) return false
  switch (a.instrument) {
    case 'convertible-notes':
      if (a.coupon !== null && b.coupon !== null) {
        return (
          a.coupon === b.coupon &&
          (a.maturity === null ||
            b.maturity === null ||
            a.maturity.slice(0, 4) === b.maturity.slice(0, 4))
        )
      }
      return near(a.amount, b.amount)
    case 'mandatory-convertible':
    case 'preferred': {
      const [x, y] = [seriesLetter(a.label), seriesLetter(b.label)]
      if (x && y && x !== y) return false
      if (a.coupon !== null && b.coupon !== null && a.coupon !== b.coupon) return false
      return Boolean(x && y) || near(a.amount, b.amount)
    }
    case 'loan': {
      const [x, y] = [facilityKinds(a.label), facilityKinds(b.label)]
      if (x.size && y.size && ![...x].some((k) => y.has(k))) return false
      return near(a.amount, b.amount)
    }
    case 'atm-program':
      return a.amount === null || b.amount === null
        ? near(a.shares, b.shares)
        : near(a.amount, b.amount)
    default:
      return near(a.amount, b.amount)
  }
}

/**
 * How far a row is from a deal it may join, in days, or null when it may not: it must state
 * the same terms as every row of the deal, come from another filing, be dated within
 * SAME_DEAL_DAYS of one of them, and be a step the deal lacks (a closing after a pricing) or
 * a second copy of one it has (the same size again). A second pricing or closing of another
 * size is a tap, new money, and a deal of its own.
 */
function distance(row: SeriesRow, deal: readonly SeriesRow[]): number | null {
  if (deal.some((d) => d.accession_no === row.accession_no || !sameTerms(row, d))) return null
  const gap = Math.min(...deal.map((d) => days(row.date, d.date)))
  if (gap > SAME_DEAL_DAYS) return null
  const peers = deal.filter((d) => stage(d.event) === stage(row.event))
  if (peers.length && !peers.some((d) => near(d.amount, row.amount))) return null
  return gap
}

/**
 * Each row's series_key: the rows of one deal share one. Rows are taken by date, each joining
 * the nearest deal it may join. A deal keeps the key its first-stored row holds, so a key
 * once published (and the alert hashed from it) stays; a deal whose first row's key another
 * deal already took gets that row's own key.
 */
export function assignSeries(rows: readonly SeriesRow[]): Map<string, string> {
  const ordered = [...rows].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.first_seen_at.localeCompare(b.first_seen_at) ||
      a.id.localeCompare(b.id),
  )
  const deals: SeriesRow[][] = []
  for (const row of ordered) {
    let best: SeriesRow[] | null = null
    let bestGap = Infinity
    for (const deal of deals) {
      const gap = distance(row, deal)
      if (gap !== null && gap < bestGap) [best, bestGap] = [deal, gap]
    }
    if (best) best.push(row)
    else deals.push([row])
  }
  const taken = new Set<string>()
  const keys = new Map<string, string>()
  for (const deal of deals) {
    const first = [...deal].sort(
      (a, b) => a.first_seen_at.localeCompare(b.first_seen_at) || a.id.localeCompare(b.id),
    )[0]!
    const key = taken.has(first.series_key)
      ? ownKey(first.cik, first.instrument, first.id)
      : first.series_key
    taken.add(key)
    for (const r of deal) keys.set(r.id, key)
  }
  return keys
}

const SERIES_COLUMNS = {
  id: tables.capitalRaises.id,
  cik: tables.capitalRaises.cik,
  instrument: tables.capitalRaises.instrument,
  event: tables.capitalRaises.event,
  date: tables.capitalRaises.date,
  currency: tables.capitalRaises.currency,
  amount: tables.capitalRaises.amount,
  shares: tables.capitalRaises.shares,
  coupon: tables.capitalRaises.coupon,
  maturity: tables.capitalRaises.maturity,
  label: tables.capitalRaises.label,
  accession_no: tables.capitalRaises.accession_no,
  series_key: tables.capitalRaises.series_key,
  first_seen_at: tables.capitalRaises.first_seen_at,
}

/** Re-keys the stored rows of one company, or of every company: returns the rows whose key changed. */
export async function rekeyRaises(db: PipelineDb, cik?: string): Promise<number> {
  const rows = await db
    .select(SERIES_COLUMNS)
    .from(tables.capitalRaises)
    .where(cik ? eq(tables.capitalRaises.cik, cik) : undefined)
  const byCik = new Map<string, SeriesRow[]>()
  for (const r of rows) byCik.set(r.cik, [...(byCik.get(r.cik) ?? []), r])
  let changed = 0
  for (const group of byCik.values()) {
    const keys = assignSeries(group)
    for (const r of group) {
      const key = keys.get(r.id)!
      if (key === r.series_key) continue
      await db
        .update(tables.capitalRaises)
        .set({ series_key: key })
        .where(eq(tables.capitalRaises.id, r.id))
      changed++
    }
  }
  return changed
}

export interface RaiseSource {
  cik: string
  accession_no: string
  form: string
  filed: string
  raw_key: string
  source_url: string
}

/**
 * Writes a filing's raises as this read states them; returns the ids that are new. A re-read
 * updates the rows it states again (their first_seen_at and series_key kept), removes the
 * ones it no longer states (a misread the reader has since learned to leave out), and
 * re-keys the company's deals.
 */
export async function insertRaises(
  db: PipelineDb,
  src: RaiseSource,
  raises: readonly RaiseTerms[],
  now: string,
): Promise<string[]> {
  const issuer = ISSUER_BY_CIK.get(src.cik)
  const stored = await db
    .select({ id: tables.capitalRaises.id })
    .from(tables.capitalRaises)
    .where(eq(tables.capitalRaises.accession_no, src.accession_no))
  const had = new Set(stored.map((r) => r.id))
  const ids: string[] = []
  for (const [i, r] of raises.entries()) {
    const id = `${src.accession_no}#${i + 1}`
    const terms = {
      instrument: r.instrument,
      class: RAISE_CLASS[r.instrument],
      event: r.event,
      date: r.date,
      currency: r.currency,
      amount: r.amount,
      amount_basis: r.amount_basis,
      shares: r.shares,
      price: r.price,
      reference_price: r.reference_price,
      reference_date: r.reference_date,
      coupon: r.coupon,
      maturity: r.maturity,
      conversion_price: r.conversion_price,
      conversion_premium_pct: r.conversion_premium_pct,
      warrants: r.warrants,
      warrant_strike: r.warrant_strike,
      warrant_expiry: r.warrant_expiry,
      label: r.label,
      quote: r.quote,
      raw_key: src.raw_key,
      source_url: src.source_url,
      fetched_at: now,
    }
    if (had.has(id)) {
      await db.update(tables.capitalRaises).set(terms).where(eq(tables.capitalRaises.id, id))
      continue
    }
    const rows = await db
      .insert(tables.capitalRaises)
      .values({
        id,
        cik: src.cik,
        ticker: issuer?.ticker ?? src.cik,
        issuer: issuer?.name ?? src.cik,
        ...terms,
        series_key: ownKey(src.cik, r.instrument, id),
        accession_no: src.accession_no,
        form: src.form,
        filed: src.filed,
        first_seen_at: now,
      })
      .onConflictDoNothing()
      .returning({ id: tables.capitalRaises.id })
    if (rows.length) ids.push(id)
  }
  const gone = [...had].filter((id) => Number(id.split('#')[1]) > raises.length)
  if (gone.length) {
    await db.delete(tables.capitalRaises).where(inArray(tables.capitalRaises.id, gone))
  }
  if (raises.length || gone.length) await rekeyRaises(db, src.cik)
  return ids
}

/**
 * Whether these notes are already stored from another document of the same deal: a tranche
 * with the same coupon, maturity year and currency, dated within SAME_DEAL_DAYS, of the same
 * size give or take a rounding. A pricing release and the closing 8-K date one deal days
 * apart; a tap of the same notes within the window is another size, and new money.
 */
export async function sameDeal(
  db: PipelineDb,
  cik: string,
  date: string,
  note: Pick<ReleaseNote, 'coupon' | 'maturity' | 'currency' | 'principal'>,
): Promise<boolean> {
  const at = Date.parse(`${date}T00:00:00Z`)
  const window = SAME_DEAL_DAYS * 86_400_000
  const rows = await db
    .select({
      maturity: tables.debtTranches.maturity,
      principal: tables.debtTranches.principal,
    })
    .from(tables.debtTranches)
    .where(
      and(
        eq(tables.debtTranches.cik, cik),
        eq(tables.debtTranches.coupon, note.coupon),
        eq(tables.debtTranches.currency, note.currency),
        between(tables.debtTranches.trade_date, utcDay(at - window), utcDay(at + window)),
      ),
    )
  return rows.some(
    (r) =>
      r.maturity.slice(0, 4) === note.maturity.slice(0, 4) &&
      // A tranche stored without a size can't be told from a tap: the same deal, as before.
      (r.principal === null ||
        Math.abs(r.principal - note.principal) <=
          CLOSING_TOLERANCE * Math.max(r.principal, note.principal)),
  )
}

/**
 * How far a straight note's closing may state a size from its pricing and still be the same
 * notes: a release rounds ("$1.6 billion" for $1,590,000,000) and an upsized closing adds a
 * little. A tap reopening the notes is a size of its own.
 */
const CLOSING_TOLERANCE = 0.05
