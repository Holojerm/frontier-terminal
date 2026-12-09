import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { provenance } from '../../../../core/server/db/tables/columns'

// ─────────────────────────────────────────────
// Off-balance-sheet obligations (layers/credit/server/obligations.ts, /api/credit/obligations)
// ─────────────────────────────────────────────

// One row per 10-Q, 10-K or 20-F of a company in issuers.ts filed since OBLIGATIONS_SINCE,
// found in its EDGAR submissions feed. Found rows wait as `pending`; a read leaves `read`
// (it stated at least one obligation), `none` (it stated none) or `failed` (retried after
// a day). A filing never changes once accepted, so a read filing is never fetched again.
export const obligationFilings = sqliteTable(
  'obligation_filings',
  {
    accession_no: text('accession_no').primaryKey(),
    cik: text('cik').notNull(),
    ticker: text('ticker').notNull(),
    form: text('form').notNull(),
    filed: text('filed').notNull(),
    // The period the filing reports, as the feed lists it.
    report_date: text('report_date'),
    // pending | read | none | failed
    status: text('status').notNull(),
    detail: text('detail'),
    obligations: integer('obligations').notNull(),
    raw_key: text('raw_key'),
    ...provenance,
  },
  (t) => [
    index('obligation_filings_status_idx').on(t.status, t.filed),
    index('obligation_filings_ticker_idx').on(t.ticker, t.filed),
    index('obligation_filings_fetched_idx').on(t.fetched_at),
  ],
)

// One row per obligation a filing states and keeps off its balance sheet: leases signed
// that haven't started, guarantees, residual value guarantees, backstops, and the most it
// could lose in entities it doesn't consolidate (parse/obligations.ts names each kind).
// `basis` xbrl is a tagged fact, with its concept and dimensions as tagged; text is a
// figure the filing states only in words. Either way `quote` is the filing's own words.
// Append-only: a later filing that repeats a date's figure is its own row, so a figure
// restated stays readable beside the first.
export const offBalanceObligations = sqliteTable(
  'off_balance_obligations',
  {
    id: text('id').primaryKey(),
    cik: text('cik').notNull(),
    ticker: text('ticker').notNull(),
    issuer: text('issuer').notNull(),
    kind: text('kind').notNull(),
    concept: text('concept'),
    dims: text('dims').notNull(),
    as_of: text('as_of').notNull(),
    value: real('value').notNull(),
    basis: text('basis').notNull(),
    quote: text('quote').notNull(),
    accession_no: text('accession_no').notNull(),
    form: text('form').notNull(),
    filed: text('filed').notNull(),
    period_end: text('period_end').notNull(),
    raw_key: text('raw_key').notNull(),
    first_seen_at: text('first_seen_at').notNull(),
    ...provenance,
  },
  (t) => [
    index('off_balance_obligations_series_idx').on(t.ticker, t.kind, t.as_of),
    index('off_balance_obligations_filed_idx').on(t.filed, t.id),
    index('off_balance_obligations_fetched_idx').on(t.fetched_at),
  ],
)
