import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { provenance } from '../../../../core/server/db/tables/columns'

// ─────────────────────────────────────────────
// Campus vehicles' notes, from their holders' N-PORT reports
// (layers/credit/server/spv-reads.ts, /api/credit/raises)
// ─────────────────────────────────────────────

// One row per fund report (Form N-PORT-P) EDGAR's full-text search finds naming a campus
// vehicle in spv.ts. Found rows wait as `pending`; a read leaves `read` (the holdings matched
// on any vehicle's CUSIP number are in spv_holdings, under the vehicle each belongs to; one
// fund holds several), `none` (the report names a vehicle but holds none of the notes) or `failed` (retried after a day). At most MARKS_PER_PERIOD
// reports are kept per vehicle and report period: enough funds to see the price they mark
// the notes at, not every holder.
export const spvReports = sqliteTable(
  'spv_reports',
  {
    accession_no: text('accession_no').primaryKey(),
    vehicle_id: text('vehicle_id').notNull(),
    cik: text('cik').notNull(),
    filer: text('filer').notNull(),
    // The last day of the month the report covers.
    period: text('period').notNull(),
    filed: text('filed').notNull(),
    // pending | read | none | failed
    status: text('status').notNull(),
    detail: text('detail'),
    series: text('series'),
    raw_key: text('raw_key'),
    ...provenance,
  },
  (t) => [
    index('spv_reports_vehicle_idx').on(t.vehicle_id, t.period),
    index('spv_reports_status_idx').on(t.status, t.filed),
    index('spv_reports_fetched_idx').on(t.fetched_at),
  ],
)

// One row per holding a read report states of a vehicle's notes: the principal the fund held
// at the period's end and the fair value it marked it at. `price` is that value over the
// principal, in percent; the coupon and maturity are the fund's statement of the note's terms.
export const spvHoldings = sqliteTable(
  'spv_holdings',
  {
    // accession_no:cusip
    id: text('id').primaryKey(),
    vehicle_id: text('vehicle_id').notNull(),
    accession_no: text('accession_no').notNull(),
    filer: text('filer').notNull(),
    series: text('series'),
    period: text('period').notNull(),
    name: text('name').notNull(),
    title: text('title').notNull(),
    cusip: text('cusip').notNull(),
    balance: real('balance').notNull(),
    units: text('units').notNull(),
    currency: text('currency').notNull(),
    value_usd: real('value_usd').notNull(),
    price: real('price'),
    coupon: real('coupon'),
    maturity: text('maturity'),
    asset_cat: text('asset_cat'),
    fair_value_level: integer('fair_value_level'),
    ...provenance,
  },
  (t) => [
    index('spv_holdings_vehicle_idx').on(t.vehicle_id, t.cusip, t.period),
    index('spv_holdings_fetched_idx').on(t.fetched_at),
  ],
)

// ─────────────────────────────────────────────
// Campus vehicles the judge finds (layers/credit/server/spv-find.ts, spv-review.ts)
// ─────────────────────────────────────────────

// One row per SEC document EDGAR's full-text search finds for a phrase only a campus vehicle's
// disclosure uses (SPV_SEARCHES). `found` until fetched; `read` with the bytes in R2 and the
// count of excerpts around the phrase, which the judge reads (judged_at set once it has);
// `failed` retried after a day.
export const spvDocuments = sqliteTable(
  'spv_documents',
  {
    // accession_no:file
    document_id: text('document_id').primaryKey(),
    accession_no: text('accession_no').notNull(),
    cik: text('cik').notNull(),
    filer: text('filer').notNull(),
    form: text('form').notNull(),
    file_type: text('file_type').notNull(),
    filed: text('filed').notNull(),
    // The SPV_SEARCHES key that found it.
    search: text('search').notNull(),
    // found | read | failed
    status: text('status').notNull(),
    detail: text('detail'),
    raw_key: text('raw_key'),
    excerpts: integer('excerpts').notNull(),
    judged_at: text('judged_at'),
    ...provenance,
  },
  (t) => [
    index('spv_documents_status_idx').on(t.status, t.judged_at, t.filed),
    index('spv_documents_filed_idx').on(t.search, t.filed),
  ],
)

// One row per vehicle the judge named in a tie that passed the Worker's checks, keyed by its
// name as compared (vehicleKey). `found` until both an issuer tie that names its campus or
// tenant and a tenant tie for the same campus pass; `tied` while its holders' reports are
// searched for the notes; `published` once a holding filed under its exact name gives the
// issuer number (cusip6), when every reader in spv-reads.ts and terminal-spv.ts takes it up
// beside the hand-read vehicles in spv.ts.
export const spvFoundVehicles = sqliteTable(
  'spv_found_vehicles',
  {
    vehicle_key: text('vehicle_key').primaryKey(),
    issuer: text('issuer').notNull(),
    campus: text('campus').notNull(),
    tenant_ticker: text('tenant_ticker').notNull(),
    // found | tied | published
    status: text('status').notNull(),
    cusip6: text('cusip6'),
    // The phrase its holders' reports were searched by.
    search: text('search'),
    detail: text('detail'),
    checked_at: text('checked_at'),
    first_seen_at: text('first_seen_at').notNull(),
    published_at: text('published_at'),
  },
  (t) => [index('spv_found_vehicles_status_idx').on(t.status)],
)

// One row per tie the judge read from a document and the Worker checked: the passage, word for
// word, and what it establishes (role), as spv.ts's hand-read ties.
export const spvFoundTies = sqliteTable(
  'spv_found_ties',
  {
    // vehicle_key:role:hash of the quote
    id: text('id').primaryKey(),
    vehicle_key: text('vehicle_key').notNull(),
    // issuer | tenant | support
    role: text('role').notNull(),
    // The campus and tenant as the reading named them, for the publish gate.
    campus: text('campus').notNull(),
    tenant_ticker: text('tenant_ticker').notNull(),
    // Whether an issuer tie's quote also names the campus or the tenant.
    links: integer('links', { mode: 'boolean' }).notNull(),
    quote: text('quote').notNull(),
    document_id: text('document_id').notNull(),
    accession_no: text('accession_no').notNull(),
    filer: text('filer').notNull(),
    form: text('form').notNull(),
    first_seen_at: text('first_seen_at').notNull(),
    ...provenance,
  },
  (t) => [index('spv_found_ties_vehicle_idx').on(t.vehicle_key, t.role)],
)
