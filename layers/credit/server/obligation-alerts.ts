// The off-balance rule: when a tracked company's new 10-Q, 10-K or 20-F states an
// off-balance-sheet obligation far larger than the same kind's figure at the date before,
// one alert per kind. No model in the loop: the headline and explanation are built from
// the two figures and the filing’s own words. It cites one change row that carries both.
//
//   notable:  up $10 billion or more, and by half or more
//   critical: up $50 billion or more, and at least doubled
//
// The figure compared is the largest the filing states at its own period end
// (obligation-series.ts), against the newest earlier date any filing states. Only a filing
// filed in the last FRESH_DAYS alerts, and only against an earlier figure, so the first
// read of a company's history is a quiet baseline. Ids hash the filing and kind, so a
// re-run writes nothing twice.

import { eq } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import {
  AlertRow,
  ChangeRow,
  contentHash,
  type Provider,
} from '#layers/core/server/utils/contracts'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { FRESH_DAYS } from './alerts'
import { ISSUER_BY_CIK } from './issuers'
import { obligationKind, obligationSeries, type ObligationRow } from './obligation-series'
import { OBLIGATION_KIND_PHRASES } from '../shared/utils/obligation-kinds'

export const OFF_BALANCE_RULE = 'off-balance-floor' as const

export const NOTABLE_RISE_USD = 10e9
export const NOTABLE_RATIO = 1.5
export const CRITICAL_RISE_USD = 50e9
export const CRITICAL_RATIO = 2

const PROVIDER_OF: Readonly<Record<string, Provider>> = { META: 'meta', GOOGL: 'google' }

const billions = (v: number) =>
  `$${(v / 1e9).toLocaleString('en-US', { maximumFractionDigits: 1 })} billion`

const day = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })

/** The tier a move earns, or null. */
export function offBalanceSeverity(before: number, after: number): 'notable' | 'critical' | null {
  const rise = after - before
  if (rise >= CRITICAL_RISE_USD && after >= before * CRITICAL_RATIO) return 'critical'
  if (rise >= NOTABLE_RISE_USD && after >= before * NOTABLE_RATIO) return 'notable'
  return null
}

export interface OffBalanceAlert {
  change: ChangeRow
  alert: AlertRow
}

/** The alerts one filing earns, a kind each; empty when none qualifies. */
export async function offBalanceAlerts(
  db: PipelineDb,
  accession_no: string,
  now: Date,
): Promise<OffBalanceAlert[]> {
  const own = await db
    .select()
    .from(tables.offBalanceObligations)
    .where(eq(tables.offBalanceObligations.accession_no, accession_no))
  const first = own[0]
  if (!first) return []
  const freshFrom = new Date(now.getTime() - FRESH_DAYS * 86_400_000).toISOString().slice(0, 10)
  if (first.filed < freshFrom) return []
  const kinds = [
    ...new Set(own.filter((r) => r.as_of === r.period_end).map((r) => obligationKind(r))),
  ]
  if (kinds.length === 0) return []
  // Every kind of the company's: a stored row's kind can differ from the one it is read as.
  const all = await db
    .select()
    .from(tables.offBalanceObligations)
    .where(eq(tables.offBalanceObligations.ticker, first.ticker))
  const series = obligationSeries(all)
  const out: OffBalanceAlert[] = []
  for (const kind of kinds) {
    const points = series.get(`${first.ticker}|${kind}`) ?? []
    const i = points.findIndex((p) => p.as_of === first.period_end)
    const next = points[i]
    const prev = i > 0 ? points[i - 1] : undefined
    // The filing must be the first to state the date, or an older filing already alerted.
    if (!next || !prev || next.rows[0]!.accession_no !== accession_no) continue
    const severity = offBalanceSeverity(prev.value, next.value)
    if (!severity) continue
    out.push(build(kind, severity, prev.rows[0]!, next.rows[0]!, prev, next))
  }
  return out
}

function build(
  kind: ObligationKind,
  severity: 'notable' | 'critical',
  before: ObligationRow,
  after: ObligationRow,
  prev: { as_of: string; value: number },
  next: { as_of: string; value: number },
): OffBalanceAlert {
  const name = ISSUER_BY_CIK.get(after.cik)?.name ?? after.issuer
  const phrase = OBLIGATION_KIND_PHRASES[kind]
  const payload = {
    ticker: after.ticker,
    cik: after.cik,
    issuer: name,
    kind,
    as_of: next.as_of,
    value: next.value,
    accession_no: after.accession_no,
    form: after.form,
    quote: after.quote,
    previous: {
      as_of: prev.as_of,
      value: prev.value,
      accession_no: before.accession_no,
      form: before.form,
      source_url: before.source_url,
      quote: before.quote,
    },
  }
  const change = ChangeRow.parse({
    id: contentHash({ rule: OFF_BALANCE_RULE, accession: after.accession_no, kind }),
    entity_key: `off_balance_obligation:${after.ticker}:${kind}:${next.as_of}`,
    entity_type: 'off_balance_obligation',
    provider: PROVIDER_OF[after.ticker] ?? 'other',
    change_type: 'modified',
    before_hash: contentHash(payload.previous),
    after_hash: contentHash(payload),
    before_json: JSON.stringify(payload.previous),
    after_json: JSON.stringify(payload),
    detected_at: after.fetched_at,
    source_url: after.source_url,
    fetched_at: after.fetched_at,
  })
  const multiple = next.value / prev.value
  const headline = `${name}’s ${phrase} rose to ${billions(next.value)}, from ${billions(prev.value)} on ${day(prev.as_of)}`
  const explanation = [
    `${name} (CIK ${after.cik}) states ${billions(next.value)} of ${phrase} as of ${day(next.as_of)} in its ${after.form} (accession ${after.accession_no}): “${after.quote}”`,
    `Its ${before.form} (accession ${before.accession_no}) stated ${billions(prev.value)} as of ${day(prev.as_of)}, so the figure is ${multiple >= 10 ? Math.round(multiple) : multiple.toFixed(1)} times as large.`,
    'These obligations sit off the balance sheet. Rule-based: no model in the loop.',
  ].join(' ')
  const alert = AlertRow.parse({
    id: contentHash({ rule: OFF_BALANCE_RULE, change_id: change.id }),
    severity,
    headline,
    explanation,
    change_ids: JSON.stringify([change.id]),
    rule: OFF_BALANCE_RULE,
    created_at: after.fetched_at,
    source_url: after.source_url,
    fetched_at: after.fetched_at,
  })
  return { change, alert }
}

/** Writes the alerts for the filings just read; returns how many were new. */
export async function writeOffBalanceAlerts(
  db: PipelineDb,
  ctx: { now: Date; accessions: readonly string[] },
): Promise<number> {
  let written = 0
  for (const accession of ctx.accessions) {
    for (const out of await offBalanceAlerts(db, accession, ctx.now)) {
      const [known] = await db
        .select({ id: tables.alerts.id })
        .from(tables.alerts)
        .where(eq(tables.alerts.id, out.alert.id))
      if (known) continue
      await db.insert(tables.changes).values(out.change).onConflictDoNothing()
      await db.insert(tables.alerts).values(out.alert).onConflictDoNothing()
      written++
    }
  }
  return written
}
