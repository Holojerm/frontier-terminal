// The new-issue rule: when a tracked company prices registered notes, one alert if the
// market charged it markedly more than on its previous deal, or the ratings it printed
// moved. No model in the loop: the headline and explanation are built from the two deals'
// rows. It cites one change row carrying both deals.
//
// The move is the spread at 5 and at 10 years (spreads.ts), the larger of the two moves
// where both deals have it. Where the market median for the company's rating bucket exists
// at both dates, the move is also given net of it, and the tier is set on the net move.
//
//   notable:  50bp or more wider, or a printed rating or outlook that differs
//   critical: 100bp or more wider, or a composite rating that falls below investment grade
//
// Only term sheets alert: an 8-K note's spread is derived from its coupon and is shown,
// never alerted. Only a deal traded in the last FRESH_DAYS alerts, and only against a
// previous deal, so the first read of a company's history is a quiet baseline. Ids hash
// the deal, so a re-run writes nothing twice.

import { and, desc, eq, inArray, lt } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import {
  AlertRow,
  ChangeRow,
  contentHash,
  type Provider,
} from '#layers/core/server/utils/contracts'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { ISSUER_BY_CIK } from './issuers'
import {
  bucketOf,
  dealPoints,
  marketAt,
  SPREAD_TENORS,
  spreadAt,
  type SpreadTenor,
} from './spreads'
import { CREDIT_IG_FLOOR, creditNotchLabel } from '../shared/utils/credit-ratings'

export const NEW_ISSUE_RULE = 'new-issue-floor' as const

export const FRESH_DAYS = 14
export const NOTABLE_BP = 50
export const CRITICAL_BP = 100

const PROVIDER_OF: Readonly<Record<string, Provider>> = { META: 'meta', GOOGL: 'google' }

type Offering = typeof tables.debtOfferings.$inferSelect

interface TenorMove {
  tenor: SpreadTenor
  before: number
  after: number
  move: number
  market_before: number | null
  market_after: number | null
  net: number | null
}

const AGENCIES = [
  ['moodys', 'Moody’s'],
  ['sp', 'S&P'],
  ['fitch', 'Fitch'],
] as const

/** What the two deals' printed ratings say changed, one phrase per agency. */
function ratingChanges(prev: Offering, next: Offering): string[] {
  const out: string[] = []
  for (const [k, name] of AGENCIES) {
    const a = prev[k]
    const b = next[k]
    const ao = prev[`${k}_outlook`]
    const bo = next[`${k}_outlook`]
    if (!a || !b) continue
    if (a !== b) out.push(`${name} ${a} to ${b}`)
    else if (ao && bo && ao !== bo) out.push(`${name} outlook ${ao} to ${bo}`)
  }
  return out
}

const monthYear = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })

export interface NewIssueAlert {
  change: ChangeRow
  alert: AlertRow
}

/** The change and alert for one tracked deal against the one before it; null when it doesn't qualify. */
export async function newIssueAlert(
  db: PipelineDb,
  next: Offering,
  now: Date,
): Promise<NewIssueAlert | null> {
  if (next.basis !== 'term-sheet' || next.scope !== 'tracked') return null
  const freshFrom = new Date(now.getTime() - FRESH_DAYS * 86_400_000).toISOString().slice(0, 10)
  if (next.trade_date < freshFrom) return null
  const [prev] = await db
    .select()
    .from(tables.debtOfferings)
    .where(
      and(
        eq(tables.debtOfferings.cik, next.cik),
        eq(tables.debtOfferings.basis, 'term-sheet'),
        lt(tables.debtOfferings.trade_date, next.trade_date),
      ),
    )
    .orderBy(desc(tables.debtOfferings.trade_date))
    .limit(1)
  if (!prev) return null

  const points = await dealPoints(db, [prev.id, next.id])
  const bucket = bucketOf(next.rating_notch)
  const moves: TenorMove[] = []
  for (const tenor of SPREAD_TENORS) {
    const before = spreadAt(points.get(prev.id) ?? [], tenor)
    const after = spreadAt(points.get(next.id) ?? [], tenor)
    if (before === null || after === null) continue
    const mb = bucket ? await marketAt(db, bucket, tenor, prev.trade_date, next.cik) : null
    const ma = bucket ? await marketAt(db, bucket, tenor, next.trade_date, next.cik) : null
    const net = mb && ma ? after - before - (ma.median_bp - mb.median_bp) : null
    moves.push({
      tenor,
      before,
      after,
      move: after - before,
      market_before: mb?.median_bp ?? null,
      market_after: ma?.median_bp ?? null,
      net,
    })
  }
  const lead = [...moves].sort((a, b) => (b.net ?? b.move) - (a.net ?? a.move))[0] ?? null
  const measured = lead ? (lead.net ?? lead.move) : null
  const changes = ratingChanges(prev, next)
  const fellOut =
    prev.rating_notch !== null &&
    next.rating_notch !== null &&
    prev.rating_notch <= CREDIT_IG_FLOOR &&
    next.rating_notch > CREDIT_IG_FLOOR

  let severity: 'notable' | 'critical' | null = null
  if (fellOut || (measured !== null && measured >= CRITICAL_BP)) severity = 'critical'
  else if ((measured !== null && measured >= NOTABLE_BP) || changes.length > 0) severity = 'notable'
  if (!severity) return null

  const issuer = ISSUER_BY_CIK.get(next.cik)
  const name = issuer?.name ?? next.issuer
  const since = monthYear(prev.trade_date)
  const headline = fellOut
    ? `${name}’s new notes carry a ${creditNotchLabel(next.rating_notch)} composite rating, below investment grade`
    : lead && measured !== null && measured >= NOTABLE_BP
      ? `${name} prices ${lead.tenor}-year notes at T+${lead.after}, ${lead.move}bp wider than in ${since}`
      : `${name}’s new term sheet prints a rating change: ${changes.join(', ')}`

  const after = {
    ticker: next.ticker,
    cik: next.cik,
    issuer: name,
    offering_id: next.id,
    accession_no: next.accession_no,
    trade_date: next.trade_date,
    ratings: {
      moodys: next.moodys,
      sp: next.sp,
      fitch: next.fitch,
      composite: creditNotchLabel(next.rating_notch),
    },
    previous: {
      offering_id: prev.id,
      accession_no: prev.accession_no,
      trade_date: prev.trade_date,
      source_url: prev.source_url,
      ratings: {
        moodys: prev.moodys,
        sp: prev.sp,
        fitch: prev.fitch,
        composite: creditNotchLabel(prev.rating_notch),
      },
    },
    spreads: moves,
    rating_changes: changes,
  }
  const change = ChangeRow.parse({
    id: contentHash({ rule: NEW_ISSUE_RULE, offering: next.id }),
    entity_key: `debt_offering:${next.id}`,
    entity_type: 'debt_offering',
    provider: PROVIDER_OF[next.ticker ?? ''] ?? 'other',
    change_type: 'added',
    before_hash: null,
    after_hash: contentHash(after),
    before_json: null,
    after_json: JSON.stringify(after),
    detected_at: next.fetched_at,
    source_url: next.source_url,
    fetched_at: next.fetched_at,
  })

  const spreadLines = moves.map((m) => {
    const market =
      m.net !== null
        ? ` Other issuers rated like it moved from ${m.market_before}bp to ${m.market_after}bp over the same dates, so net of the market the move is ${m.net}bp.`
        : ''
    return `At ${m.tenor} years its spread over Treasuries was ${m.after}bp, against ${m.before}bp on ${prev.trade_date}.${market}`
  })
  const explanation = [
    `${name} (CIK ${next.cik}) priced notes on ${next.trade_date}, per its pricing term sheet (accession ${next.accession_no}).`,
    ...spreadLines,
    moves.length === 0 ? 'The two deals have no tranches near 5 or 10 years to compare.' : '',
    changes.length ? `Ratings printed on the two term sheets: ${changes.join('; ')}.` : '',
    fellOut
      ? `The composite of its printed ratings went from ${creditNotchLabel(prev.rating_notch)} to ${creditNotchLabel(next.rating_notch)}.`
      : '',
    'The spreads are the ones each term sheet states. Rule-based: no model in the loop.',
  ]
    .filter(Boolean)
    .join(' ')
  const alert = AlertRow.parse({
    id: contentHash({ rule: NEW_ISSUE_RULE, change_id: change.id }),
    severity,
    headline,
    explanation,
    change_ids: JSON.stringify([change.id]),
    rule: NEW_ISSUE_RULE,
    created_at: next.fetched_at,
    source_url: next.source_url,
    fetched_at: next.fetched_at,
  })
  return { change, alert }
}

/** Writes the alerts for the deals just read; returns how many were new. */
export async function writeNewIssueAlerts(
  db: PipelineDb,
  ctx: { now: Date; offeringIds: readonly string[] },
): Promise<number> {
  if (ctx.offeringIds.length === 0) return 0
  const offerings = await db
    .select()
    .from(tables.debtOfferings)
    .where(inArray(tables.debtOfferings.id, [...ctx.offeringIds]))
  let written = 0
  for (const o of offerings) {
    const out = await newIssueAlert(db, o, ctx.now)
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
