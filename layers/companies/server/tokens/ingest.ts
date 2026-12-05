// The token-claims reader, a step of the hourly call run (../calls/ingest.ts › runCallReads):
//
//   1. the hand-read pages in curated/token-claims.json become token_claims rows, and a row
//      whose entry left the file is deleted;
//   2. call documents already read whose stored text this reader has not seen, newest call
//      first, are read back from R2 and their stated volumes (extract.ts) stored. A document
//      read in the same run is picked up here too, so a new call never waits on the backfill.
//
// Both sources are quote-only: a row keeps at most 25 words of the sentence.

import { and, desc, eq, isNotNull, isNull, notInArray } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import type { RawReader } from '#layers/core/server/utils/pipeline-raw'
import { callCompany } from '../calls/curated'
import type { DocSentence } from '../calls/text'
import curated from '../curated/token-claims.json'
import { extractVolumes, perDay, type StatedVolume, type TokenPeriod } from './extract'
import { curatedClaims, type CuratedClaim } from './curated'

/** Documents read back from R2 per run: the backfill is about 1,500. */
export const TOKEN_DOCS_PER_RUN = 60

type Insert = typeof tables.tokenClaims.$inferInsert
type Doc = typeof tables.callDocuments.$inferSelect

/** The tracked lab a call company is, where it is one. */
const LAB_OF_TICKER: Readonly<Record<string, LabId>> = { GOOGL: 'google', META: 'meta' }

export function callClaimRows(doc: Doc, volumes: readonly StatedVolume[], now: string): Insert[] {
  const c = callCompany(doc.ticker)
  return volumes.map((v) => ({
    // A figure in the release and on the call is one claim.
    id: contentHash({
      origin: 'call',
      ticker: doc.ticker,
      on: doc.call_date,
      n: v.tokens,
      per: v.per,
    }),
    stated_by: c.company,
    ticker: doc.ticker,
    lab: LAB_OF_TICKER[doc.ticker] ?? null,
    stated_on: doc.call_date,
    tokens: v.tokens,
    per: v.per,
    per_day: perDay(v.tokens, v.per),
    qualifier: v.qualifier,
    scope: null,
    quote: v.quote,
    origin: 'call',
    document_id: doc.id,
    first_seen_at: now,
    source_url: doc.page_url ?? doc.url,
    fetched_at: doc.fetched_at,
  }))
}

export function pageClaimRow(c: CuratedClaim, now: string): Insert {
  return {
    id: contentHash({ origin: 'page', url: c.url, n: c.tokens, per: c.per }),
    stated_by: c.company,
    ticker: null,
    lab: c.lab,
    stated_on: c.published,
    tokens: c.tokens,
    per: c.per,
    per_day: perDay(c.tokens, c.per as TokenPeriod),
    qualifier: c.qualifier,
    scope: c.scope,
    quote: c.quote,
    origin: 'page',
    document_id: null,
    first_seen_at: now,
    source_url: c.url,
    fetched_at: c.read_at,
  }
}

async function insertAll(db: PipelineDb, rows: readonly Insert[]): Promise<void> {
  // D1 caps a statement at 100 bound parameters; a row binds 16.
  for (let i = 0; i < rows.length; i += 5)
    await db
      .insert(tables.tokenClaims)
      .values(rows.slice(i, i + 5))
      .onConflictDoNothing()
}

/** Step 1: the hand-read pages, mirrored into the table. */
export async function syncTokenPages(db: PipelineDb, now: Date): Promise<number> {
  const rows = curatedClaims(curated).map((c) => pageClaimRow(c, now.toISOString()))
  await insertAll(db, rows)
  await db.delete(tables.tokenClaims).where(
    and(
      eq(tables.tokenClaims.origin, 'page'),
      notInArray(
        tables.tokenClaims.id,
        rows.map((r) => r.id),
      ),
    ),
  )
  return rows.length
}

/** Step 2: call text held in R2 that this reader has not seen. */
export async function readCallTokens(
  db: PipelineDb,
  deps: { readRaw: RawReader; now: Date },
  limit = TOKEN_DOCS_PER_RUN,
): Promise<{ documents: number; claims: number }> {
  const now = deps.now.toISOString()
  const docs = await db
    .select()
    .from(tables.callDocuments)
    .where(
      and(
        eq(tables.callDocuments.status, 'read'),
        isNotNull(tables.callDocuments.raw_key),
        isNull(tables.callDocuments.tokens_read_at),
      ),
    )
    .orderBy(desc(tables.callDocuments.call_date), tables.callDocuments.id)
    .limit(limit)
  let claims = 0
  for (const doc of docs) {
    const body = await deps.readRaw(doc.raw_key!)
    const sentences = body
      ? ((JSON.parse(body) as { sentences?: DocSentence[] }).sentences ?? [])
      : []
    const rows = callClaimRows(doc, extractVolumes(sentences), now)
    await insertAll(db, rows)
    claims += rows.length
    await db
      .update(tables.callDocuments)
      .set({ tokens_read_at: now })
      .where(eq(tables.callDocuments.id, doc.id))
  }
  return { documents: docs.length, claims }
}
