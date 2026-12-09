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
  (t) => [index('spv_holdings_vehicle_idx').on(t.vehicle_id, t.cusip, t.period)],
)
