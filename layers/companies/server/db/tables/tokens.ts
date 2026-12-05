import { index, sqliteTable, text, real } from 'drizzle-orm/sqlite-core'
import { provenance } from '../../../../core/server/db/tables/columns'

// Token volumes a company stated in its own words (layers/companies/server/tokens/): read
// from the earnings calls we hold (call_documents, kept privately in R2) and hand-read from
// labs' and inference clouds' own pages (curated/token-claims.json). Each row is one figure
// over one period, with the qualifier the company put on it and a quote of at most 25 words.
// `per_day` is the figure spread over its period, for comparing claims; null for a running
// total. Not market share: each company chose its own number and its own counting.
export const tokenClaims = sqliteTable(
  'token_claims',
  {
    id: text('id').primaryKey(),
    stated_by: text('stated_by').notNull(),
    ticker: text('ticker'),
    lab: text('lab'),
    stated_on: text('stated_on').notNull(),
    tokens: real('tokens').notNull(),
    per: text('per').notNull(),
    per_day: real('per_day'),
    qualifier: text('qualifier').notNull(),
    scope: text('scope'),
    quote: text('quote').notNull(),
    origin: text('origin').notNull(),
    document_id: text('document_id'),
    first_seen_at: text('first_seen_at').notNull(),
    ...provenance,
  },
  (t) => [
    index('token_claims_stated_idx').on(t.stated_on),
    index('token_claims_lab_idx').on(t.lab, t.stated_on),
  ],
)
