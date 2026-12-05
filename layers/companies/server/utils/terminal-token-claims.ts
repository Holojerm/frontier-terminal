// The token volumes /api/token-claims serves: every figure a company stated in its own words,
// from its earnings calls or its own pages (layers/companies/server/tokens/). As of T it
// keeps what was first seen by T.

import { desc, lte, sql } from 'drizzle-orm'

import * as tables from '#server/db/schema'

export const TOKEN_CLAIMS_METHOD =
  'Token volumes companies stated in their own words: read from the earnings calls we hold (releases, transcripts and our transcripts of replays) and from labs’ and inference clouds’ own pages, never from social posts or press reports. Each row keeps the figure, the period it covers, the company’s qualifier (“more than”, “nearly”) and a quote of at most 25 words. Per day spreads the figure evenly over its period. Counts of customers past a mark and tokens per GPU or watt are left out.'

export const TOKEN_CLAIMS_CAVEAT =
  'Each company chose its own number, its own timing and its own counting (input and output, cached or not, one product or all), so claims don’t add up and aren’t market share.'

/** The cache key's data stamp. */
export async function tokenClaimsStamp(db: PipelineDb): Promise<string> {
  const [r] = await db
    .select({
      n: sql<number>`count(*)`,
      last: sql<string | null>`max(${tables.tokenClaims.first_seen_at})`,
    })
    .from(tables.tokenClaims)
  return `${r?.n ?? 0}:${r?.last ?? ''}`
}

type Row = typeof tables.tokenClaims.$inferSelect

export const tokenClaimRow = (r: Row): TokenClaimRow => ({
  id: r.id,
  company: r.stated_by,
  ticker: r.ticker,
  lab: r.lab as LabId | null,
  stated_on: r.stated_on,
  tokens: r.tokens,
  per: r.per as TokenPer,
  per_day: r.per_day,
  qualifier: r.qualifier as TokenQualifier,
  scope: r.scope,
  quote: r.quote,
  origin: r.origin as TokenClaimRow['origin'],
  source_url: r.source_url,
  fetched_at: r.fetched_at,
})

/** Pure: one line per company, the newest company first. */
export function tokenClaimCompanies(rows: readonly TokenClaimRow[]): TokenClaimCompany[] {
  const by = new Map<string, TokenClaimRow[]>()
  for (const r of rows) by.set(r.company, [...(by.get(r.company) ?? []), r])
  return [...by.values()]
    .map((claims) => ({
      company: claims[0]!.company,
      lab: claims[0]!.lab,
      claims: claims.length,
      latest: claims.find((c) => c.per_day !== null) ?? claims[0]!,
    }))
    .sort(
      (a, b) =>
        b.latest.stated_on.localeCompare(a.latest.stated_on) || a.company.localeCompare(b.company),
    )
}

/** Newest statement first; among one day's, the larger daily figure first. */
const order = (a: TokenClaimRow, b: TokenClaimRow) =>
  b.stated_on.localeCompare(a.stated_on) ||
  (b.per_day ?? 0) - (a.per_day ?? 0) ||
  a.id.localeCompare(b.id)

export async function queryTokenClaims(
  db: PipelineDb,
  ctx: QueryContext,
): Promise<TokenClaimsData> {
  const stored = await db
    .select()
    .from(tables.tokenClaims)
    .where(ctx.at ? lte(tables.tokenClaims.first_seen_at, ctx.at) : undefined)
    .orderBy(desc(tables.tokenClaims.stated_on))
  const rows = stored.map(tokenClaimRow).sort(order)
  return {
    ...stampOf(ctx),
    method: TOKEN_CLAIMS_METHOD,
    caveat: TOKEN_CLAIMS_CAVEAT,
    rows,
    companies: tokenClaimCompanies(rows),
  }
}

/** One lab's claims, cut from the all-company payload. */
export function tokenClaimsForLab(data: TokenClaimsData, lab: LabId): TokenClaimsData {
  const rows = data.rows.filter((r) => r.lab === lab)
  return { ...data, rows, companies: tokenClaimCompanies(rows) }
}
