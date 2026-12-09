import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { provenance } from '../../../../core/server/db/tables/columns'

// ─────────────────────────────────────────────
// Capital raises (layers/credit/server/raises.ts, /api/credit/raises)
// ─────────────────────────────────────────────

// One row per filing the SEC requires when a company raises money: an 8-K with Item 2.03
// (a direct financial obligation: notes closed, a loan signed) or Item 3.02 (shares sold
// privately), and a prospectus supplement (Form 424B2/3/4/5/7). Found in the company's
// EDGAR submissions feed. Found rows wait as `pending`; a read leaves `read`,
// `not-a-raise` (the filing says why: a preliminary, a resale, a guarantee),
// `unread` (a shape the reader doesn't know: shown as a gap, never guessed at) or
// `failed` (retried after a day).
export const raiseFilings = sqliteTable(
  'raise_filings',
  {
    accession_no: text('accession_no').primaryKey(),
    cik: text('cik').notNull(),
    ticker: text('ticker').notNull(),
    form: text('form').notNull(),
    // An 8-K's item numbers as the feed lists them, or ''.
    items: text('items').notNull(),
    filed: text('filed').notNull(),
    // pending | read | not-a-raise | unread | failed
    status: text('status').notNull(),
    detail: text('detail'),
    // What the read wrote: rows in capital_raises, and straight notes in debt_offerings.
    raises: integer('raises').notNull(),
    notes: integer('notes').notNull(),
    raw_key: text('raw_key'),
    ...provenance,
  },
  (t) => [
    index('raise_filings_status_idx').on(t.status, t.filed),
    index('raise_filings_ticker_idx').on(t.ticker, t.filed),
    index('raise_filings_fetched_idx').on(t.fetched_at),
  ],
)

// One row per raise a filing states, as stated, never merged across filings: the filings of
// one deal (a convertible priced and closed, a private sale agreed and closed, a loan in two
// 8-Ks) are rows with one `series_key` (raise-store.ts), and a reader takes the latest event
// of a series. Straight notes are not here: they are debt_offerings,
// with their spreads. `amount_basis` says what `amount` is: principal (notes), gross
// proceeds (shares sold), commitment (a loan signed, not money drawn) or program size (the
// most an at-the-market program may sell, not money raised). `amount` is null where a
// program is sized in shares.
export const capitalRaises = sqliteTable(
  'capital_raises',
  {
    id: text('id').primaryKey(),
    cik: text('cik').notNull(),
    ticker: text('ticker').notNull(),
    issuer: text('issuer').notNull(),
    // convertible-notes | mandatory-convertible | preferred | common-stock |
    // private-placement | atm-program | loan
    instrument: text('instrument').notNull(),
    // debt | hybrid | equity
    class: text('class').notNull(),
    // priced | closed | signed | program
    event: text('event').notNull(),
    date: text('date').notNull(),
    currency: text('currency').notNull(),
    amount: real('amount'),
    amount_basis: text('amount_basis').notNull(),
    shares: real('shares'),
    price: real('price'),
    reference_price: real('reference_price'),
    reference_date: text('reference_date'),
    coupon: real('coupon'),
    maturity: text('maturity'),
    conversion_price: real('conversion_price'),
    conversion_premium_pct: real('conversion_premium_pct'),
    warrants: real('warrants'),
    warrant_strike: real('warrant_strike'),
    warrant_expiry: text('warrant_expiry'),
    label: text('label').notNull(),
    quote: text('quote').notNull(),
    series_key: text('series_key').notNull(),
    accession_no: text('accession_no').notNull(),
    form: text('form').notNull(),
    filed: text('filed').notNull(),
    raw_key: text('raw_key').notNull(),
    first_seen_at: text('first_seen_at').notNull(),
    ...provenance,
  },
  (t) => [
    index('capital_raises_cik_idx').on(t.cik, t.date),
    index('capital_raises_instrument_idx').on(t.instrument, t.date),
    index('capital_raises_series_idx').on(t.series_key),
    index('capital_raises_fetched_idx').on(t.fetched_at),
  ],
)

// The older pages of a company's submissions feed (filings.files), each read once: EDGAR
// never adds to a page once it is listed.
export const raiseFeedPages = sqliteTable('raise_feed_pages', {
  name: text('name').primaryKey(),
  cik: text('cik').notNull(),
  filing_from: text('filing_from').notNull(),
  filing_to: text('filing_to').notNull(),
  filings: integer('filings').notNull(),
  read_at: text('read_at').notNull(),
})
