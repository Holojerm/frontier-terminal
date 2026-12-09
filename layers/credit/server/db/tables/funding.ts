import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { provenance } from '../../../../core/server/db/tables/columns'

// ─────────────────────────────────────────────
// Financing cash flows (layers/credit/server/cash-flow.ts, /api/credit/raises)
// ─────────────────────────────────────────────

// One row per 10-Q, 10-K or 20-F of a company in issuers.ts filed since RAISES_SINCE, found
// in its EDGAR submissions feed. A read fetches the filing's FilingSummary.xml, the cash-flow
// statement it names, and the primary document (for the shares sold at the market). Found
// rows wait as `pending`; a read leaves `read`, `none` (no cash-flow statement the reader
// can find: shown as a gap) or `failed` (retried after a day). A filing never changes once
// accepted, so a read filing is never fetched again.
export const cashFlowFilings = sqliteTable(
  'cash_flow_filings',
  {
    accession_no: text('accession_no').primaryKey(),
    cik: text('cik').notNull(),
    ticker: text('ticker').notNull(),
    form: text('form').notNull(),
    filed: text('filed').notNull(),
    report_date: text('report_date'),
    // pending | read | none | failed
    status: text('status').notNull(),
    detail: text('detail'),
    // The R page the cash-flow statement is on (R6.htm), once found.
    report: text('report'),
    // What the read wrote: rows in financing_lines and in atm_sales.
    lines: integer('lines').notNull(),
    atm_sales: integer('atm_sales').notNull(),
    raw_key: text('raw_key'),
    ...provenance,
  },
  (t) => [
    index('cash_flow_filings_status_idx').on(t.status, t.filed),
    index('cash_flow_filings_ticker_idx').on(t.ticker, t.filed),
    index('cash_flow_filings_fetched_idx').on(t.fetched_at),
  ],
)

// One row per financing inflow a cash-flow statement states, per column, as filed: year to
// date, gross or net as the company prints it, in US dollars. `bucket` is what the line is
// (debt, short-term, equity, partners), read from its XBRL element and label
// (parse/cash-flow.ts); `atm` marks shares the label says were sold at the market. Lines
// that are not raises (employee plans, options, repayments, the catch-all) are not stored.
// A later filing's comparative column is its own row, so a restated figure stays readable.
export const financingLines = sqliteTable(
  'financing_lines',
  {
    // accession_no|element|period_end|months
    id: text('id').primaryKey(),
    cik: text('cik').notNull(),
    ticker: text('ticker').notNull(),
    accession_no: text('accession_no').notNull(),
    form: text('form').notNull(),
    filed: text('filed').notNull(),
    element: text('element').notNull(),
    label: text('label').notNull(),
    bucket: text('bucket').notNull(),
    atm: integer('atm', { mode: 'boolean' }).notNull(),
    period_end: text('period_end').notNull(),
    months: integer('months').notNull(),
    value: real('value').notNull(),
    raw_key: text('raw_key').notNull(),
    ...provenance,
  },
  (t) => [
    index('financing_lines_cik_idx').on(t.cik, t.period_end),
    index('financing_lines_accession_idx').on(t.accession_no),
  ],
)

// One row per sentence of a 10-Q, 10-K or 20-F that says how many shares the company sold
// under an at-the-market program, and for how much, in a period it names
// (parse/atm-sales.ts). `amount_basis` says whether the filing gave gross or net proceeds.
// The period runs from `period_start` to `period_end`; `months` is 3, 6, 9 or 12 where the
// filing says "N months ended", else null (a range it names, or sales after the balance
// sheet date, which run to the day it was filed).
export const atmSales = sqliteTable(
  'atm_sales',
  {
    // accession_no#n
    id: text('id').primaryKey(),
    cik: text('cik').notNull(),
    ticker: text('ticker').notNull(),
    accession_no: text('accession_no').notNull(),
    form: text('form').notNull(),
    filed: text('filed').notNull(),
    period_start: text('period_start').notNull(),
    period_end: text('period_end').notNull(),
    months: integer('months'),
    shares: real('shares'),
    currency: text('currency').notNull(),
    amount: real('amount').notNull(),
    // gross-proceeds | net-proceeds
    amount_basis: text('amount_basis').notNull(),
    quote: text('quote').notNull(),
    raw_key: text('raw_key').notNull(),
    ...provenance,
  },
  (t) => [index('atm_sales_cik_idx').on(t.cik, t.period_end)],
)

// ─────────────────────────────────────────────
// Form D (layers/credit/server/form-d.ts, /api/credit/raises)
// ─────────────────────────────────────────────

// One row per Form D or D/A a private company on the platform filed since RAISES_SINCE
// (issuers.ts PRIVATE_FILERS): the notice a company must file within 15 days of the first
// sale of securities it sells without registering them. Found rows wait as `pending`; a
// read fills the offering's figures as the notice states them, in US dollars. A D/A
// restates its offering, so `offering_key` (the first notice's accession) groups a notice
// with its amendments, and a reader takes the newest. `total_offering` is null when the
// notice says the size is indefinite. `amount_sold` is cumulative for the offering, not
// what was sold since the last notice.
export const formDFilings = sqliteTable(
  'form_d_filings',
  {
    accession_no: text('accession_no').primaryKey(),
    entity_id: text('entity_id').notNull(),
    cik: text('cik').notNull(),
    issuer: text('issuer').notNull(),
    form: text('form').notNull(),
    filed: text('filed').notNull(),
    // pending | read | failed
    status: text('status').notNull(),
    detail: text('detail'),
    offering_key: text('offering_key'),
    first_sale: text('first_sale'),
    more_than_one_year: integer('more_than_one_year', { mode: 'boolean' }),
    securities: text('securities'),
    exemptions: text('exemptions'),
    total_offering: real('total_offering'),
    amount_sold: real('amount_sold'),
    remaining: real('remaining'),
    investors: integer('investors'),
    clarification: text('clarification'),
    raw_key: text('raw_key'),
    ...provenance,
  },
  (t) => [
    index('form_d_filings_status_idx').on(t.status, t.filed),
    index('form_d_filings_entity_idx').on(t.entity_id, t.filed),
    index('form_d_filings_fetched_idx').on(t.fetched_at),
  ],
)
