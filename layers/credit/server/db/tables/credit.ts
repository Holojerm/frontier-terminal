import { index, integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { provenance } from '../../../../core/server/db/tables/columns'

// ─────────────────────────────────────────────
// New-issue debt (layers/credit/server/, /api/credit)
// ─────────────────────────────────────────────

// One row per SEC document the credit reader found: a pricing term sheet (Form FWP) or an
// 8-K pricing release. `scope` is `tracked` for the companies in issuers.ts and `sweep`
// for every other issuer's term sheet, read only to build the new-issue curve. Found
// rows wait as `pending`; a read leaves `read`, `failed` (retried after a day),
// `unparsed` (no tranche could be read) or `not-debt` (a release with no straight notes).
export const creditDocuments = sqliteTable(
  'credit_documents',
  {
    // EDGAR's id for the file: <accession>:<file name>.
    document_id: text('document_id').primaryKey(),
    accession_no: text('accession_no').notNull(),
    cik: text('cik').notNull(),
    // The filer as EDGAR displays it: "ORACLE CORP  (ORCL)  (CIK 0001341439)".
    filer: text('filer').notNull(),
    form: text('form').notNull(),
    file_type: text('file_type').notNull(),
    filed: text('filed').notNull(),
    // term-sheet | pricing-release
    kind: text('kind').notNull(),
    // tracked | sweep
    scope: text('scope').notNull(),
    // pending | read | failed | unparsed | not-debt
    status: text('status').notNull(),
    detail: text('detail'),
    raw_key: text('raw_key'),
    tranches: integer('tranches').notNull(),
    ...provenance,
  },
  (t) => [
    index('credit_documents_status_idx').on(t.status, t.filed),
    index('credit_documents_cik_idx').on(t.cik, t.filed),
  ],
)

// One row per deal: the document it was read from, its trade date, and the ratings the
// issuer printed on it, as printed. `rating_notch` is the index-style composite of those
// ratings (the middle of three, the lower of two), 1 = AAA, 10 = BBB-, 11 = BB+.
export const debtOfferings = sqliteTable(
  'debt_offerings',
  {
    // The document it was read from (credit_documents.document_id).
    id: text('id').primaryKey(),
    cik: text('cik').notNull(),
    // Null for a sweep issuer outside issuers.ts.
    ticker: text('ticker'),
    issuer: text('issuer').notNull(),
    accession_no: text('accession_no').notNull(),
    form: text('form').notNull(),
    filed: text('filed').notNull(),
    trade_date: text('trade_date').notNull(),
    settlement_date: text('settlement_date'),
    // term-sheet | pricing-release
    basis: text('basis').notNull(),
    // tracked | sweep
    scope: text('scope').notNull(),
    moodys: text('moodys'),
    moodys_outlook: text('moodys_outlook'),
    sp: text('sp'),
    sp_outlook: text('sp_outlook'),
    fitch: text('fitch'),
    fitch_outlook: text('fitch_outlook'),
    rating_notch: integer('rating_notch'),
    // The ratings line as the document prints it.
    ratings_text: text('ratings_text'),
    raw_key: text('raw_key').notNull(),
    first_seen_at: text('first_seen_at').notNull(),
    ...provenance,
  },
  (t) => [
    index('debt_offerings_cik_idx').on(t.cik, t.trade_date),
    index('debt_offerings_scope_idx').on(t.scope, t.trade_date),
  ],
)

// One row per tranche of a deal. `spread_bp` is the spread over the benchmark the
// document states (`spread_basis` stated), or, for an 8-K note with no term sheet, its
// coupon less the Treasury par yield at the same tenor on the trade date (`derived`,
// which assumes the note sold at par). `check` compares a stated spread with the
// document's own benchmark yield and yield: ok, mismatch or unchecked.
export const debtTranches = sqliteTable(
  'debt_tranches',
  {
    // <offering id>#<n>, n from 1 in document order.
    id: text('id').primaryKey(),
    offering_id: text('offering_id').notNull(),
    cik: text('cik').notNull(),
    ticker: text('ticker'),
    trade_date: text('trade_date').notNull(),
    // "4.950% notes due 2031", "Floating rate notes due 2029".
    label: text('label').notNull(),
    // USD | EUR | GBP | CHF | JPY | CAD | AUD
    currency: text('currency').notNull(),
    principal: real('principal'),
    maturity: text('maturity').notNull(),
    // year | day: an 8-K that names only the year of maturity is read as 1 July.
    maturity_precision: text('maturity_precision').notNull(),
    tenor_years: real('tenor_years').notNull(),
    coupon: real('coupon'),
    // fixed | floating | convertible
    rate_type: text('rate_type').notNull(),
    price_to_public: real('price_to_public'),
    benchmark: text('benchmark'),
    // treasury | other
    benchmark_kind: text('benchmark_kind'),
    benchmark_yield: real('benchmark_yield'),
    spread_bp: real('spread_bp'),
    yield: real('yield'),
    // stated | derived
    spread_basis: text('spread_basis'),
    // ok | mismatch | unchecked
    check: text('check').notNull(),
    cusip: text('cusip'),
    // The document's words the spread (or, for an 8-K, the coupon) was read from.
    quote: text('quote').notNull(),
    ...provenance,
  },
  (t) => [
    index('debt_tranches_cik_idx').on(t.cik, t.trade_date),
    index('debt_tranches_offering_idx').on(t.offering_id),
    index('debt_tranches_curve_idx').on(t.benchmark_kind, t.trade_date),
  ],
)

// The US Treasury's daily par yield curve, one row per date and tenor, read only to set
// an 8-K note's coupon against the Treasury yield at its tenor.
export const treasuryParCurve = sqliteTable(
  'treasury_par_curve',
  {
    date: text('date').notNull(),
    tenor_months: integer('tenor_months').notNull(),
    yield: real('yield').notNull(),
    ...provenance,
  },
  (t) => [primaryKey({ columns: [t.date, t.tenor_months] })],
)

// Which months of every issuer's term sheets the sweep has searched (sweep.ts), so each
// is searched once and the current month again until it ends.
export const creditSweepMonths = sqliteTable('credit_sweep_months', {
  month: text('month').primaryKey(),
  searched_at: text('searched_at').notNull(),
  hits: integer('hits').notNull(),
  // done | partial (EDGAR's search stops at 10,000 hits; a month past it reads its first pages)
  status: text('status').notNull(),
})
