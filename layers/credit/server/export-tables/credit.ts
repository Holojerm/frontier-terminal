// New-issue debt, as read from the issuers' own SEC filings. Part of EXPORT_TABLES
// (server/registries/export-tables.ts), which fixes the order.

import * as tables from '#server/db/schema'
import {
  byColumn,
  plainTable,
  type ExportTable,
} from '#layers/core/server/utils/terminal-export-views'

const provenance = (what: string) =>
  ({
    source_url: { type: 'text', provenance: true, meaning: `The ${what} on EDGAR.` },
    fetched_at: {
      type: 'timestamp',
      provenance: true,
      meaning: 'When we fetched the filing, in UTC.',
    },
  }) as const

export const CREDIT_TABLES = {
  debt_offerings: plainTable(
    'debt_offerings',
    'One row per debt deal, read from the issuer’s own SEC filing: a pricing term sheet (Form FWP) for registered notes, or an 8-K pricing release for notes sold to institutions under Rule 144A. scope is tracked for the companies the site follows (Oracle, the hyperscalers, the chip makers, the data-center landlords and financiers, the neoclouds and campus builders) and sweep for every other issuer, read only for the market medians. Ratings are as the issuer printed them on the deal.',
    tables.debtOfferings,
    {
      id: {
        type: 'text',
        key: true,
        meaning:
          'EDGAR’s id for the document: <accession number>:<file name>. debt_tranches.offering_id joins here.',
      },
      cik: { type: 'text', meaning: 'The issuer’s SEC CIK, without leading zeros.' },
      ticker: {
        type: 'text',
        nullable: true,
        meaning: 'The tracked company’s ticker. Null for a sweep issuer.',
      },
      issuer: {
        type: 'text',
        meaning: 'The tracked company’s name, or the filer as EDGAR names it for a sweep issuer.',
      },
      accession_no: { type: 'text', meaning: 'The filing’s EDGAR accession number.' },
      form: { type: 'text', meaning: 'FWP, 8-K or 6-K.' },
      filed: { type: 'date', meaning: 'The day the filing was filed.' },
      trade_date: {
        type: 'date',
        meaning:
          'The day the deal priced, as the document prints it (the filing date where it prints none).',
      },
      settlement_date: {
        type: 'date',
        nullable: true,
        meaning: 'The day the notes settle, where the document prints it.',
      },
      basis: {
        type: 'text',
        meaning:
          'term-sheet (a Form FWP pricing term sheet) or pricing-release (an 8-K or 6-K press release).',
      },
      scope: {
        type: 'text',
        meaning: 'tracked (a company the site follows) or sweep (read for the market medians).',
      },
      moodys: {
        type: 'text',
        nullable: true,
        meaning:
          'Moody’s rating as printed on the deal. Null where it prints none, or where the document doesn’t say which rating is Moody’s.',
      },
      moodys_outlook: { type: 'text', nullable: true, meaning: 'Moody’s outlook as printed.' },
      sp: {
        type: 'text',
        nullable: true,
        meaning:
          'S&P’s rating as printed. Null where it prints none, or where the document lists S&P-scale ratings without naming the agency.',
      },
      sp_outlook: { type: 'text', nullable: true, meaning: 'S&P’s outlook as printed.' },
      fitch: { type: 'text', nullable: true, meaning: 'Fitch’s rating as printed.' },
      fitch_outlook: { type: 'text', nullable: true, meaning: 'Fitch’s outlook as printed.' },
      rating_notch: {
        type: 'number',
        nullable: true,
        meaning:
          'The composite of every rating printed (the middle of three, the lower of two), as a notch: 1 is AAA, 10 is BBB- (the last investment-grade notch), 11 is BB+.',
      },
      ratings_text: {
        type: 'text',
        nullable: true,
        meaning: 'The ratings line as the document prints it.',
      },
      raw_key: { type: 'text', meaning: 'Where the filing’s bytes are kept in our object store.' },
      first_seen_at: { type: 'timestamp', meaning: 'When the row entered the table, in UTC.' },
      ...provenance('filing the deal was read from'),
    },
    [tables.debtOfferings.id],
    byColumn(tables.debtOfferings.first_seen_at),
  ),
  debt_tranches: plainTable(
    'debt_tranches',
    'One row per tranche of a deal in debt_offerings: size, coupon, maturity and, for a fixed-rate tranche, its spread over the benchmark. spread_basis stated is the spread the term sheet prints. derived is an 8-K note’s coupon less the Treasury par yield at its tenor on the trade date, which assumes the note sold at par and is filled only for a USD note that is not an add-on and has no other issue price stated. Convertible notes are left out.',
    tables.debtTranches,
    {
      id: { type: 'text', key: true, meaning: '<offering id>#<n>, n from 1 in document order.' },
      offering_id: { type: 'text', meaning: 'The deal: debt_offerings.id.' },
      cik: { type: 'text', meaning: 'The issuer’s SEC CIK, without leading zeros.' },
      ticker: { type: 'text', nullable: true, meaning: 'The tracked company’s ticker, or null.' },
      trade_date: { type: 'date', meaning: 'The day the deal priced.' },
      label: {
        type: 'text',
        meaning:
          'The tranche: "4.950% notes due 2031", or "6.192% amortizing notes due 2042" for notes repaid in instalments.',
      },
      currency: { type: 'text', meaning: 'USD, EUR, GBP and so on.' },
      principal: {
        type: 'number',
        unit: 'the tranche’s currency',
        nullable: true,
        meaning: 'The principal amount.',
      },
      maturity: { type: 'date', meaning: 'The maturity date.' },
      maturity_precision: {
        type: 'text',
        meaning:
          'day, or year where an 8-K names only the year ("notes due 2030"), read as 1 July of that year.',
      },
      tenor_years: {
        type: 'number',
        unit: 'years',
        meaning: 'Years from settlement (or the trade date) to maturity.',
      },
      coupon: {
        type: 'number',
        unit: 'percent a year',
        nullable: true,
        meaning: 'The coupon. Null for a floating-rate tranche.',
      },
      rate_type: { type: 'text', meaning: 'fixed, floating or convertible.' },
      price_to_public: {
        type: 'number',
        unit: 'percent of principal',
        nullable: true,
        meaning: 'The issue price, where the document states it.',
      },
      benchmark: {
        type: 'text',
        nullable: true,
        meaning:
          'The benchmark as the term sheet names it ("UST 4.000% due May 31, 2028"), or "Treasury par curve, <date>" for a derived spread.',
      },
      benchmark_kind: {
        type: 'text',
        nullable: true,
        meaning: 'treasury, or other (a Bund, a gilt, mid-swaps).',
      },
      benchmark_yield: {
        type: 'number',
        unit: 'percent',
        nullable: true,
        meaning: 'The benchmark’s yield, as printed or read off the par curve.',
      },
      spread_bp: {
        type: 'number',
        unit: 'basis points',
        nullable: true,
        meaning: 'The spread over the benchmark. Null where none is printed or derived.',
      },
      yield: {
        type: 'number',
        unit: 'percent',
        nullable: true,
        meaning: 'The yield to maturity, as printed.',
      },
      spread_basis: {
        type: 'text',
        nullable: true,
        meaning: 'stated (printed on the term sheet) or derived (an 8-K note, see the table).',
      },
      check: {
        type: 'text',
        meaning:
          'ok where benchmark_yield plus spread_bp is within 0.03 percentage points of yield, mismatch where it isn’t, unchecked where the document doesn’t print all three.',
      },
      cusip: { type: 'text', nullable: true, meaning: 'The tranche’s CUSIP, where printed.' },
      quote: {
        type: 'text',
        meaning: 'The document’s words the spread, or an 8-K note’s coupon, was read from.',
      },
      ...provenance('filing the tranche was read from'),
    },
    [tables.debtTranches.id],
    'an 8-K note’s derived spread is filled in place once the Treasury curve covers its trade date, so the table’s past isn’t kept.',
  ),
  off_balance_obligations: plainTable(
    'off_balance_obligations',
    'One row per obligation a tracked company’s 10-Q, 10-K or 20-F states and keeps off its balance sheet, since 2024: leases signed but not yet started, leases signed for others, maximum exposure under guarantees, residual value guarantees, backstops of others’ leases and power contracts, and the most it could lose in entities it doesn’t consolidate. Most are XBRL facts, read with the sentence or table row they sit in. A filing that tags no lease not yet started may say one in words, read as basis text. Figures overlap (a total beside its parts, a guarantee inside a loss exposure), so don’t add them up.',
    tables.offBalanceObligations,
    {
      id: {
        type: 'text',
        key: true,
        meaning: '<accession number>|<concept, or text>|<dims>|<as_of>.',
      },
      cik: { type: 'text', meaning: 'The company’s SEC CIK, without leading zeros.' },
      ticker: { type: 'text', meaning: 'The company’s ticker.' },
      issuer: { type: 'text', meaning: 'The company’s name.' },
      kind: {
        type: 'text',
        meaning:
          'lease-not-commenced, lease-for-others (to assign or sublease to others), guarantee, residual-value-guarantee, credit-backstop or vie-exposure. As first read: /credit shows a guarantee whose own sentence says backstop as credit-backstop (Broadcom’s, read before Dec 8 2026).',
      },
      concept: {
        type: 'text',
        nullable: true,
        meaning:
          'The XBRL concept as tagged, prefix included (orcl:… is Oracle’s own). Null for a figure stated only in words.',
      },
      dims: {
        type: 'text',
        meaning:
          'The tag’s dimensions as axis=member pairs, sorted and joined with ;. Empty for none.',
      },
      as_of: {
        type: 'date',
        meaning:
          'The date the figure is as of. It can be after period_end, for an obligation signed after the period.',
      },
      value: { type: 'number', unit: 'USD', meaning: 'The figure, in dollars.' },
      basis: {
        type: 'text',
        meaning: 'xbrl (a tagged fact) or text (stated only in words).',
      },
      quote: {
        type: 'text',
        meaning:
          'The filing’s words: the sentence or table row the figure is in, with the sentence before it where it leans on one.',
      },
      accession_no: { type: 'text', meaning: 'The filing’s EDGAR accession number.' },
      form: { type: 'text', meaning: '10-Q, 10-K or 20-F.' },
      filed: { type: 'date', meaning: 'The day the filing was filed.' },
      period_end: { type: 'date', meaning: 'The end of the period the filing reports.' },
      raw_key: { type: 'text', meaning: 'Where the filing’s bytes are kept in our object store.' },
      first_seen_at: { type: 'timestamp', meaning: 'When the row entered the table, in UTC.' },
      ...provenance('filing’s primary document the figure was read from'),
    },
    [tables.offBalanceObligations.id],
    byColumn(tables.offBalanceObligations.first_seen_at),
  ),
} satisfies Record<string, ExportTable>
