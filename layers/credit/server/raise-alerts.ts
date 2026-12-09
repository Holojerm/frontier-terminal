// The raise rule: when a tracked company raises money, or opens a program to, one alert per
// raise. No model in the loop: the headline and explanation are built from the raise's row,
// as its filing states it.
//
//   notable:  any raise dated in the last FRESH_DAYS: notes that convert, preferred, shares
//             sold to the public or privately, an at-the-market program, a loan signed
//   critical: the company's first raise of that kind since RAISES_SINCE, once every earlier
//             filing of the company's has been read (so a backfill can't call one first)
//
// The filings of one deal are one series (raise-store.ts): a convertible priced in a release
// and closed in an 8-K, a private sale agreed and then closed. The alert's id hashes the
// series, so the second filing writes nothing new. Straight notes are not here: the
// new-issue rule (alerts.ts) reads their spreads.

import { and, eq, inArray, lt, ne, or } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import {
  AlertRow,
  ChangeRow,
  contentHash,
  type Provider,
} from '#layers/core/server/utils/contracts'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { dayStamp } from '#layers/core/shared/utils/terminal-format'
import { FRESH_DAYS } from './alerts'
import { raiseAmountText, RAISE_INSTRUMENT_NAME } from '../shared/utils/credit-raises'

export const RAISE_RULE = 'raise-floor' as const

const PROVIDER_OF: Readonly<Record<string, Provider>> = { META: 'meta', GOOGL: 'google' }

type Raise = typeof tables.capitalRaises.$inferSelect

export interface RaiseAlert {
  change: ChangeRow
  alert: AlertRow
}

/** Whether every filing of the company's filed before this one has been read. */
async function historyRead(db: PipelineDb, r: Raise): Promise<boolean> {
  const [open] = await db
    .select({ id: tables.raiseFilings.accession_no })
    .from(tables.raiseFilings)
    .where(
      and(
        eq(tables.raiseFilings.cik, r.cik),
        lt(tables.raiseFilings.filed, r.filed),
        or(eq(tables.raiseFilings.status, 'pending'), eq(tables.raiseFilings.status, 'failed')),
      ),
    )
    .limit(1)
  return !open
}

/** The change and alert for one raise; null when it doesn't qualify. */
export async function raiseAlert(db: PipelineDb, r: Raise, now: Date): Promise<RaiseAlert | null> {
  const freshFrom = new Date(now.getTime() - FRESH_DAYS * 86_400_000).toISOString().slice(0, 10)
  if (r.date < freshFrom) return null

  const [earlier] = await db
    .select({ id: tables.capitalRaises.id })
    .from(tables.capitalRaises)
    .where(
      and(
        eq(tables.capitalRaises.cik, r.cik),
        eq(tables.capitalRaises.instrument, r.instrument),
        ne(tables.capitalRaises.series_key, r.series_key),
        lt(tables.capitalRaises.date, r.date),
      ),
    )
    .limit(1)
  const first = !earlier && (await historyRead(db, r))
  const severity = first ? 'critical' : 'notable'

  const kind = RAISE_INSTRUMENT_NAME[r.instrument as keyof typeof RAISE_INSTRUMENT_NAME] ?? r.label
  const size = raiseAmountText(r)
  const headline =
    r.event === 'program'
      ? `${r.issuer} opens ${size ? `a ${size} ` : 'an '}at-the-market program to sell shares`
      : r.event === 'signed' && r.instrument !== 'loan'
        ? `${r.issuer} agrees to sell ${size ? `${size} of ` : ''}${r.label}`
        : r.event === 'signed'
          ? `${r.issuer} signs ${size ? `a ${size} ` : 'a '}${r.label}`
          : `${r.issuer} ${r.event === 'priced' ? 'prices' : 'closes'} ${size ? `${size} of ` : ''}${r.label}`

  const after = {
    ticker: r.ticker,
    cik: r.cik,
    issuer: r.issuer,
    raise_id: r.id,
    series_key: r.series_key,
    instrument: r.instrument,
    class: r.class,
    event: r.event,
    date: r.date,
    currency: r.currency,
    amount: r.amount,
    amount_basis: r.amount_basis,
    shares: r.shares,
    price: r.price,
    reference_price: r.reference_price,
    coupon: r.coupon,
    maturity: r.maturity,
    conversion_price: r.conversion_price,
    conversion_premium_pct: r.conversion_premium_pct,
    warrants: r.warrants,
    warrant_strike: r.warrant_strike,
    accession_no: r.accession_no,
    form: r.form,
    first_of_kind: first,
  }
  const change = ChangeRow.parse({
    id: contentHash({ rule: RAISE_RULE, series: r.series_key }),
    entity_key: `capital_raise:${r.series_key}`,
    entity_type: 'capital_raise',
    provider: PROVIDER_OF[r.ticker] ?? 'other',
    change_type: 'added',
    before_hash: null,
    after_hash: contentHash(after),
    before_json: null,
    after_json: JSON.stringify(after),
    detected_at: r.fetched_at,
    source_url: r.source_url,
    fetched_at: r.fetched_at,
  })

  const terms = [
    r.price !== null && r.shares !== null
      ? `${r.shares.toLocaleString('en-US')} at $${r.price} each.`
      : '',
    r.reference_price !== null
      ? `The last sale price before it was $${r.reference_price}${r.reference_date ? ` on ${dayStamp(r.reference_date)}` : ''}.`
      : '',
    r.conversion_price !== null
      ? `They convert at $${r.conversion_price} a share${r.conversion_premium_pct !== null ? `, ${r.conversion_premium_pct}% above the last sale price` : ''}.`
      : '',
    r.warrants !== null
      ? `With ${r.warrants.toLocaleString('en-US')} warrants${r.warrant_strike !== null ? ` at $${r.warrant_strike}` : ''}${r.warrant_expiry ? `, expiring ${dayStamp(r.warrant_expiry)}` : ''}.`
      : '',
    r.amount_basis === 'commitment'
      ? 'The amount is what the lenders committed, not what was drawn.'
      : '',
    r.amount_basis === 'program-size'
      ? 'The amount is the most the program may sell, not money raised.'
      : '',
  ]
  const explanation = [
    `${r.issuer} (CIK ${r.cik}) reported ${kind} dated ${dayStamp(r.date)} in its ${r.form} (accession ${r.accession_no}): ${r.label}.`,
    ...terms,
    first ? `It is the company’s first ${kind} on record since 2024.` : '',
    'Read from the filing the SEC requires. Rule-based: no model in the loop.',
  ]
    .filter(Boolean)
    .join(' ')
  const alert = AlertRow.parse({
    id: contentHash({ rule: RAISE_RULE, change_id: change.id }),
    severity,
    headline,
    explanation,
    change_ids: JSON.stringify([change.id]),
    rule: RAISE_RULE,
    created_at: r.fetched_at,
    source_url: r.source_url,
    fetched_at: r.fetched_at,
  })
  return { change, alert }
}

/** Writes the alerts for the raises just read; returns how many were new. */
export async function writeRaiseAlerts(
  db: PipelineDb,
  ctx: { now: Date; ids: readonly string[] },
): Promise<number> {
  if (ctx.ids.length === 0) return 0
  const raises = await db
    .select()
    .from(tables.capitalRaises)
    .where(inArray(tables.capitalRaises.id, [...ctx.ids]))
  let written = 0
  for (const r of raises) {
    const out = await raiseAlert(db, r, ctx.now)
    if (!out) continue
    const [known] = await db
      .select({ id: tables.alerts.id })
      .from(tables.alerts)
      .where(eq(tables.alerts.id, out.alert.id))
    if (known) continue
    await db.insert(tables.changes).values(out.change).onConflictDoNothing()
    await db.insert(tables.alerts).values(out.alert).onConflictDoNothing()
    written++
  }
  return written
}
