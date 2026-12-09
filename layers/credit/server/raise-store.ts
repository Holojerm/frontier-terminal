// The writes the capital-raises record shares between its two readers: the raises reader
// (raises.ts), which reads closing 8-Ks and prospectus supplements, and the credit reader
// (ingest.ts), whose 8-K pricing releases also price convertibles. Rows are written as each
// filing states them, never merged: `series_key` ties a convertible's pricing to its closing.

import { and, between, eq } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { utcDay } from '#layers/core/shared/utils/dates'
import { ISSUER_BY_CIK } from './issuers'
import type { ReleaseNote } from './parse/pricing-release'
import { RAISE_CLASS, type RaiseTerms } from './parse/raises'

/** How far apart a note's pricing and its closing may be dated and still be one deal. */
export const SAME_DEAL_DAYS = 45

/** One series of raises: a convertible by its coupon, maturity year and currency; else one filing's row. */
export function seriesKey(cik: string, r: RaiseTerms, accession_no: string, i: number): string {
  if (r.instrument === 'convertible-notes' && r.coupon !== null) {
    return `${cik}|convertible-notes|${r.currency}|${r.coupon}|${(r.maturity ?? r.date).slice(0, 4)}`
  }
  return `${cik}|${r.instrument}|${accession_no}#${i + 1}`
}

export interface RaiseSource {
  cik: string
  accession_no: string
  form: string
  filed: string
  raw_key: string
  source_url: string
}

/** Writes a filing's raises; returns the ids written. A re-read writes nothing twice. */
export async function insertRaises(
  db: PipelineDb,
  src: RaiseSource,
  raises: readonly RaiseTerms[],
  now: string,
): Promise<string[]> {
  const issuer = ISSUER_BY_CIK.get(src.cik)
  const ids: string[] = []
  for (const [i, r] of raises.entries()) {
    const id = `${src.accession_no}#${i + 1}`
    const rows = await db
      .insert(tables.capitalRaises)
      .values({
        id,
        cik: src.cik,
        ticker: issuer?.ticker ?? src.cik,
        issuer: issuer?.name ?? src.cik,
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
        series_key: seriesKey(src.cik, r, src.accession_no, i),
        accession_no: src.accession_no,
        form: src.form,
        filed: src.filed,
        raw_key: src.raw_key,
        first_seen_at: now,
        source_url: src.source_url,
        fetched_at: now,
      })
      .onConflictDoNothing()
      .returning({ id: tables.capitalRaises.id })
    if (rows.length) ids.push(id)
  }
  return ids
}

/**
 * Whether the company's notes are already stored from another document of the same deal: a
 * tranche with the same coupon and maturity year dated within SAME_DEAL_DAYS. A pricing
 * release and the closing 8-K date one deal days apart, and a closing may state a size the
 * release rounded.
 */
export async function sameDeal(
  db: PipelineDb,
  cik: string,
  date: string,
  note: Pick<ReleaseNote, 'coupon' | 'maturity'>,
): Promise<boolean> {
  const at = Date.parse(`${date}T00:00:00Z`)
  const window = SAME_DEAL_DAYS * 86_400_000
  const rows = await db
    .select({ maturity: tables.debtTranches.maturity })
    .from(tables.debtTranches)
    .where(
      and(
        eq(tables.debtTranches.cik, cik),
        eq(tables.debtTranches.coupon, note.coupon),
        between(tables.debtTranches.trade_date, utcDay(at - window), utcDay(at + window)),
      ),
    )
  return rows.some((r) => r.maturity.slice(0, 4) === note.maturity.slice(0, 4))
}
