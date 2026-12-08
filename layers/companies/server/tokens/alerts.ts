// The token-claims rule: a token volume a company states that we first hold within FRESH_DAYS,
// on a call or page dated within STATED_DAYS, raises one alert, set beside the same company's
// previous figure over the same period. No model in the loop.
//
// Both windows keep the backfill quiet: the reader works through years of held call text, and
// a figure stated long ago is history, not news. Ids hash (company, period, date): each figure
// fires once, and a figure in the release and on the call is one claim already.

import * as tables from '#server/db/schema'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { writeFindings, type Finding } from '#layers/core/server/pipeline/observation-alerts'
import type { Provider } from '#layers/core/server/utils/contracts'
import { dayStamp } from '#layers/core/shared/utils/terminal-format'
import { tokenClaimRow } from '../utils/terminal-token-claims'

export const TOKEN_CLAIM_RULE = 'token-claim-floor' as const

/** A claim first held more than this long ago is not news to the feed. */
export const FRESH_DAYS = 3
/** A claim stated more than this long before it was first held is a backfill. */
export const STATED_DAYS = 21

const ORIGIN_TEXT: Record<TokenClaimRow['origin'], string> = {
  call: 'on its earnings call',
  page: 'on its own site',
}

/** Pure: the findings for claims held now, each against the one before it. */
export function tokenClaimFindings(
  all: readonly TokenClaimRow[],
  held: readonly (TokenClaimRow & { first_seen_at: string })[],
  now: Date,
): Finding[] {
  const out: Finding[] = []
  for (const c of held) {
    const seen = Date.parse(c.first_seen_at)
    if (now.getTime() - seen > FRESH_DAYS * DAY_MS) continue
    if (seen - Date.parse(`${c.stated_on}T00:00:00Z`) > STATED_DAYS * DAY_MS) continue
    const before = all
      .filter((p) => p.company === c.company && p.per === c.per && p.stated_on < c.stated_on)
      .sort((a, b) => b.stated_on.localeCompare(a.stated_on))[0]
    const versus = before
      ? `, against ${tokenClaimText(before)} on ${dayStamp(before.stated_on)}`
      : ''
    const change = before && before.tokens > 0 ? (c.tokens - before.tokens) / before.tokens : null
    const provider: Provider = c.lab ?? 'other'
    out.push({
      rule: TOKEN_CLAIM_RULE,
      entity_type: 'token_claim',
      entity_key: `token_claim:${c.company}:${c.per}`,
      provider,
      period: c.stated_on,
      change_type: before ? 'modified' : 'added',
      before: before
        ? {
            summary: `${before.company} · ${tokenClaimText(before)} · ${dayStamp(before.stated_on)}`,
            tokens: before.tokens,
            per: before.per,
            qualifier: before.qualifier,
            stated_on: before.stated_on,
            source_url: before.source_url,
          }
        : null,
      after: {
        company: c.company,
        summary: `${c.company} · ${tokenClaimText(c)} · ${dayStamp(c.stated_on)}`,
        tokens: c.tokens,
        per: c.per,
        per_day: c.per_day,
        qualifier: c.qualifier,
        stated_on: c.stated_on,
        origin: c.origin,
        quote: c.quote,
        change_share: change,
      },
      headline: `${c.company} states ${tokenClaimText(c)}${versus}`,
      explanation: [
        `${c.company} stated ${tokenClaimText(c)} ${ORIGIN_TEXT[c.origin]} of ${dayStamp(c.stated_on)}: “${c.quote}”${c.scope ? ` It counts ${c.scope}.` : ''}`,
        before
          ? `Its previous figure over the same period, on ${dayStamp(before.stated_on)}, was ${tokenClaimText(before)}.`
          : `It is the first figure over this period we hold from ${c.company}.`,
        'Each company chooses its own number, timing and counting, so this isn’t market share.',
        'Rule-based: a token volume a company stated in its own words, first held within three days and stated within three weeks before. No model in the loop.',
      ].join(' '),
      source_url: c.source_url,
      fetched_at: c.fetched_at,
    })
  }
  return out
}

export async function writeTokenClaimAlerts(
  db: PipelineDb,
  now = new Date(),
): Promise<{ written: number; findings: number }> {
  const all = await db.select().from(tables.tokenClaims)
  const since = new Date(now.getTime() - FRESH_DAYS * DAY_MS).toISOString()
  const held = all
    .filter((r) => r.first_seen_at >= since)
    .map((r) => ({ ...tokenClaimRow(r), first_seen_at: r.first_seen_at }))
  const findings = tokenClaimFindings(all.map(tokenClaimRow), held, now)
  return { written: await writeFindings(db, findings, now), findings: findings.length }
}
