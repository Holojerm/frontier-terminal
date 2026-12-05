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
    // Who stated it, by name: a listed company, a lab or an inference cloud.
    stated_by: text('stated_by').notNull(),
    ticker: text('ticker'),
    lab: text('lab'), // a tracked lab's id, else null
    stated_on: text('stated_on').notNull(), // the call's date or the page's
    tokens: real('tokens').notNull(),
    per: text('per').notNull(), // minute | day | week | month | quarter | year | to_date
    per_day: real('per_day'),
    qualifier: text('qualifier').notNull(), // exact | about | more_than | nearly | at_least
    scope: text('scope'), // what was counted, in the company's words (pages only)
    quote: text('quote').notNull(),
    origin: text('origin').notNull(), // call | page
    document_id: text('document_id'), // call_documents.id, for a call
    first_seen_at: text('first_seen_at').notNull(),
    ...provenance,
  },
  (t) => [
    index('token_claims_stated_idx').on(t.stated_on),
    index('token_claims_lab_idx').on(t.lab, t.stated_on),
  ],
)

export type TokenClaim = typeof tokenClaims.$inferSelect
