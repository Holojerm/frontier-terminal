// New-issue debt, as read from the issuers' own SEC filings. Part of EXPORT_TABLES
// (server/registries/export-tables.ts), which fixes the order.

import { eq } from 'drizzle-orm'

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
    'One row per debt deal, read from the issuer’s own SEC filing. That is a pricing term sheet (Form FWP) for registered notes, or an 8-K pricing release for notes sold to institutions under Rule 144A. Ratings are as the issuer printed them on the deal.\n\nRows with scope tracked are the companies the site follows (Oracle, the hyperscalers, the listed labs, the chip makers, the data-center landlords and financiers, the neoclouds and campus builders). Rows with scope sweep are every other issuer, read only for the market medians.',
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
          'term-sheet (a Form FWP pricing term sheet), pricing-release (an 8-K or 6-K press release) or closing-8k (the 8-K a company files when notes close, read where no release of the deal is stored).',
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
    'One row per tranche of a deal in debt_offerings. It has size, coupon, maturity and, for a fixed-rate tranche, its spread over the benchmark. Convertible notes are left out and are in capital_raises. With spread_basis stated, the spread is the one the term sheet prints.\n\nWith derived, it is an 8-K note’s coupon less the Treasury par yield at its tenor on the trade date. That assumes the note sold at par. It is filled only for a USD note that is not an add-on and has no other issue price stated.',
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
    'One row per obligation a tracked company’s 10-Q, 10-K or 20-F states and keeps off its balance sheet, since 2024.\n\nThat covers leases signed but not yet started, leases signed for others, maximum exposure under guarantees, and residual value guarantees. It also covers backstops of others’ leases and power contracts, and the most it could lose in entities it doesn’t consolidate.\n\nMost are XBRL facts, read with the sentence or table row they sit in. A filing that tags no lease not yet started may say one in words, read as basis text. Figures overlap (a total beside its parts, a guarantee inside a loss exposure), so don’t add them up.',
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
          'The tag’s dimensions as dimension=member pairs, sorted and joined with ;. Empty for none.',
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
  capital_raises: plainTable(
    'capital_raises',
    'One row per raise a tracked company reported since 2024, other than straight notes (those are debt_offerings). Each is read from a filing the SEC requires.\n\nThat is an 8-K with Item 2.03 (notes closed, a loan signed) or Item 3.02 (shares sold privately), a prospectus supplement (Form 424B2/3/5), or an 8-K pricing release for convertibles.\n\nRows follow each filing. The filings of one deal share a series_key, so take the newest row of a series. The amount_basis column says what amount is. A loan’s commitment or a program’s cap is not money raised.',
    tables.capitalRaises,
    {
      id: {
        type: 'text',
        key: true,
        meaning: '<accession number>#<n>, n from 1 in the filing’s order.',
      },
      cik: { type: 'text', meaning: 'The company’s SEC CIK, without leading zeros.' },
      ticker: { type: 'text', meaning: 'The company’s ticker.' },
      issuer: { type: 'text', meaning: 'The company’s name.' },
      instrument: {
        type: 'text',
        meaning:
          'convertible-notes, mandatory-convertible (preferred that converts on a set date), preferred, common-stock (shares sold under a prospectus, with any pre-funded warrants), private-placement (shares sold privately), atm-program (shares sold through agents over time, up to a cap) or loan.',
      },
      class: {
        type: 'text',
        meaning:
          'debt (a loan), hybrid (convertibles and preferred) or equity (shares and programs).',
      },
      event: {
        type: 'text',
        meaning:
          'priced (a prospectus or pricing release), closed (an 8-K closing), signed (a loan agreement) or program (an at-the-market program opened).',
      },
      date: { type: 'date', meaning: 'The day the filing gives for the event.' },
      currency: { type: 'text', meaning: 'USD, EUR and so on.' },
      amount: {
        type: 'number',
        unit: 'the raise’s currency',
        nullable: true,
        meaning: 'The size, as amount_basis says. Null for a program sized in shares.',
      },
      amount_basis: {
        type: 'text',
        meaning:
          'principal (notes), gross-proceeds (shares sold, before fees), commitment (what lenders committed, not what was drawn) or program-size (the most a program may sell, not money raised).',
      },
      shares: {
        type: 'number',
        nullable: true,
        meaning:
          'Shares, depositary shares or pre-funded warrants sold, or a program’s cap in shares.',
      },
      price: {
        type: 'number',
        unit: 'the raise’s currency',
        nullable: true,
        meaning: 'The price per share or depositary share.',
      },
      reference_price: {
        type: 'number',
        unit: 'the raise’s currency',
        nullable: true,
        meaning: 'The last sale price the filing states before the raise.',
      },
      reference_date: { type: 'date', nullable: true, meaning: 'The day of reference_price.' },
      coupon: {
        type: 'number',
        unit: 'percent a year',
        nullable: true,
        meaning: 'A note’s coupon or a preferred’s dividend rate.',
      },
      maturity: {
        type: 'date',
        nullable: true,
        meaning:
          'A note’s maturity, or a mandatory convertible’s conversion date. 1 July where the filing names only the year.',
      },
      conversion_price: {
        type: 'number',
        unit: 'the raise’s currency',
        nullable: true,
        meaning: 'The price per share a convertible converts at, as stated.',
      },
      conversion_premium_pct: {
        type: 'number',
        unit: 'percent',
        nullable: true,
        meaning: 'The conversion premium over the last sale price, as stated.',
      },
      warrants: {
        type: 'number',
        nullable: true,
        meaning: 'Warrants sold with the shares (pre-funded warrants are in shares).',
      },
      warrant_strike: {
        type: 'number',
        unit: 'the raise’s currency',
        nullable: true,
        meaning: 'The warrants’ exercise price, the highest where there are several.',
      },
      warrant_expiry: { type: 'date', nullable: true, meaning: 'When the warrants expire.' },
      label: {
        type: 'text',
        meaning:
          'The raise in a few words: "1.75% convertible notes due 2032", "7,000,000 shares and 43,000,000 pre-funded warrants, with 50,000,000 warrants".',
      },
      quote: { type: 'text', meaning: 'The filing’s words the raise was read from.' },
      series_key: {
        type: 'text',
        meaning:
          'Groups the filings of one deal, such as a pricing and its closing: same company, within 45 days, same terms. Terms are a convertible’s coupon and maturity year, a preferred’s series and rate, else a size within 1%. A second pricing of another size is a tap, its own deal.',
      },
      accession_no: { type: 'text', meaning: 'The filing’s EDGAR accession number.' },
      form: { type: 'text', meaning: '8-K, 424B2, 424B3, 424B5 and so on.' },
      filed: { type: 'date', meaning: 'The day the filing was filed.' },
      raw_key: { type: 'text', meaning: 'Where the filing’s bytes are kept in our object store.' },
      first_seen_at: { type: 'timestamp', meaning: 'When the row entered the table, in UTC.' },
      ...provenance('document the raise was read from'),
    },
    [tables.capitalRaises.id],
    byColumn(tables.capitalRaises.first_seen_at),
  ),
  financing_lines: plainTable(
    'financing_lines',
    'One row per money-raising line of a cash-flow statement, per column, as filed in a 10-Q, 10-K or 20-F since 2024: the check on capital_raises. Borrowing, share sales and partners’ money are kept, repayments and employee plans are not. Where filings repeat a period, take the newest.',
    tables.financingLines,
    {
      id: {
        type: 'text',
        key: true,
        meaning: '<accession number>|<XBRL element>|<period_end>|<months>.',
      },
      cik: { type: 'text', meaning: 'The company’s SEC CIK, without leading zeros.' },
      ticker: { type: 'text', meaning: 'The company’s ticker.' },
      accession_no: { type: 'text', meaning: 'The filing’s EDGAR accession number.' },
      form: { type: 'text', meaning: '10-Q, 10-K or 20-F.' },
      filed: { type: 'date', meaning: 'The day the filing was filed.' },
      element: {
        type: 'text',
        meaning:
          'The line’s XBRL element: us-gaap:ProceedsFromIssuanceOfLongTermDebt, or a company’s own (hut:ProceedsFromLoansAndNotesPayables).',
      },
      label: { type: 'text', meaning: 'The line as the statement prints it.' },
      bucket: {
        type: 'text',
        meaning:
          'debt (borrowing over a year), short-term (commercial paper and other short borrowing, often net), equity (shares, preferred, warrants and SAFEs sold) or partners (money a partner put into a project the company consolidates).',
      },
      atm: {
        type: 'boolean',
        meaning: 'The label says the shares were sold at the market.',
      },
      period_end: { type: 'date', meaning: 'The day the column’s span ends.' },
      months: {
        type: 'integer',
        meaning: 'The column’s span in months, 3, 6, 9 or 12, to period_end.',
      },
      value: {
        type: 'number',
        unit: 'USD',
        meaning:
          'The line as filed, gross or net of fees as the company prints it. A net short-term line can be negative.',
      },
      raw_key: {
        type: 'text',
        meaning: 'Where the statement’s bytes are kept in our object store.',
      },
      ...provenance('cash-flow statement page the line was read from'),
    },
    [tables.financingLines.id],
    byColumn(tables.financingLines.fetched_at),
  ),
  atm_sales: plainTable(
    'atm_sales',
    'One row per sentence of a 10-Q, 10-K or 20-F since 2024 that states shares sold at the market in a period. A program’s cap is in capital_raises, and this is what was sold under it. A sale restated in a later filing is its own row.',
    tables.atmSales,
    {
      id: {
        type: 'text',
        key: true,
        meaning: '<accession number>#<n>, n from 1 in the filing’s order.',
      },
      cik: { type: 'text', meaning: 'The company’s SEC CIK, without leading zeros.' },
      ticker: { type: 'text', meaning: 'The company’s ticker.' },
      accession_no: { type: 'text', meaning: 'The filing’s EDGAR accession number.' },
      form: { type: 'text', meaning: '10-Q, 10-K or 20-F.' },
      filed: { type: 'date', meaning: 'The day the filing was filed.' },
      period_start: { type: 'date', meaning: 'The first day of the period the sales fall in.' },
      period_end: {
        type: 'date',
        meaning:
          'The last day of the period. For sales after the balance-sheet date, the day the filing was filed.',
      },
      months: {
        type: 'integer',
        nullable: true,
        meaning:
          '3, 6, 9 or 12 where the filing says "N months ended". Null for a range it names or sales after the balance-sheet date.',
      },
      shares: { type: 'number', nullable: true, meaning: 'Shares sold in the period.' },
      currency: { type: 'text', meaning: 'USD, EUR and so on.' },
      amount: {
        type: 'number',
        unit: 'the sale’s currency',
        meaning: 'The proceeds, as amount_basis says.',
      },
      amount_basis: {
        type: 'text',
        meaning: 'gross-proceeds (before fees) or net-proceeds (after them), as the filing says.',
      },
      quote: { type: 'text', meaning: 'The filing’s words the sales were read from.' },
      raw_key: {
        type: 'text',
        meaning: 'Where the filing’s bytes are kept in our object store.',
      },
      ...provenance('filing’s primary document the sales were read from'),
    },
    [tables.atmSales.id],
    byColumn(tables.atmSales.fetched_at),
  ),
  form_d_filings: plainTable(
    'form_d_filings',
    'One row per Form D or D/A filed since 2024 by Crusoe or Lambda, due within 15 days of a first unregistered sale. The newest notice with an offering_key states that offering. Its amount_sold is the total to date. Only notices read are served.',
    tables.formDFilings,
    {
      accession_no: { type: 'text', key: true, meaning: 'The notice’s EDGAR accession number.' },
      entity_id: { type: 'text', meaning: 'Our id for the company: crusoe, lambda.' },
      cik: { type: 'text', meaning: 'The company’s SEC CIK, without leading zeros.' },
      issuer: { type: 'text', meaning: 'The company’s name as we track it.' },
      form: { type: 'text', meaning: 'D, or D/A for an amendment.' },
      filed: { type: 'date', meaning: 'The day the notice was filed.' },
      status: { type: 'text', meaning: 'read: every row served is.' },
      detail: { type: 'text', nullable: true, meaning: 'Why a read failed. Null when read.' },
      offering_key: {
        type: 'text',
        nullable: true,
        meaning: 'The accession number of the offering’s first notice (its own for a D).',
      },
      first_sale: {
        type: 'date',
        nullable: true,
        meaning: 'The day of the first sale, as stated. Null when it has yet to occur.',
      },
      more_than_one_year: {
        type: 'boolean',
        nullable: true,
        meaning: 'The notice says the offering will last more than a year.',
      },
      securities: {
        type: 'text',
        nullable: true,
        meaning:
          'What is offered, comma-separated as the form’s boxes name it (equity, debt, option and so on).',
      },
      exemptions: {
        type: 'text',
        nullable: true,
        meaning: 'The exemptions claimed, comma-separated (06b is Rule 506(b), 06c Rule 506(c)).',
      },
      total_offering: {
        type: 'number',
        unit: 'USD',
        nullable: true,
        meaning: 'The offering’s size. Null where the notice says indefinite.',
      },
      amount_sold: { type: 'number', unit: 'USD', nullable: true, meaning: 'Sold to date.' },
      remaining: {
        type: 'number',
        unit: 'USD',
        nullable: true,
        meaning: 'Left to sell. Null where the size is indefinite.',
      },
      investors: {
        type: 'integer',
        nullable: true,
        meaning: 'How many investors have bought so far.',
      },
      clarification: {
        type: 'text',
        nullable: true,
        meaning: 'The notice’s own clarification of what it reports, in its words.',
      },
      raw_key: {
        type: 'text',
        nullable: true,
        meaning: 'Where the notice’s bytes are kept in our object store.',
      },
      ...provenance('notice as EDGAR renders it'),
    },
    [tables.formDFilings.accession_no],
    'a notice is filled in place when it is read, so the table’s past isn’t kept.',
    undefined,
    undefined,
    eq(tables.formDFilings.status, 'read'),
  ),
  spv_holdings: plainTable(
    'spv_holdings',
    'One row per holding of a campus vehicle’s notes that a fund reported on Form N-PORT. The vehicles fund a campus a tracked company leases. Each row is one fund’s principal at a month’s end and the value it marked it at.',
    tables.spvHoldings,
    {
      id: {
        type: 'text',
        key: true,
        meaning: 'The report’s accession number and the CUSIP, joined by a colon.',
      },
      vehicle_id: { type: 'text', meaning: 'Our id for the vehicle: beignet, rd-michigan.' },
      accession_no: { type: 'text', meaning: 'The fund report’s EDGAR accession number.' },
      filer: { type: 'text', meaning: 'The fund trust that filed the report, as EDGAR names it.' },
      series: {
        type: 'text',
        nullable: true,
        meaning: 'The fund within the trust, as the report names it.',
      },
      period: { type: 'date', meaning: 'The last day of the month the report covers.' },
      name: { type: 'text', meaning: 'The issuer’s name as the fund states it.' },
      title: { type: 'text', meaning: 'The security’s title as the fund states it.' },
      cusip: {
        type: 'text',
        meaning: 'The note’s CUSIP. Its first six characters are the issuer’s.',
      },
      balance: { type: 'number', meaning: 'The amount held: principal when units is PA.' },
      units: { type: 'text', meaning: 'PA for principal amount, NS for shares.' },
      currency: { type: 'text', meaning: 'The currency of the balance.' },
      value_usd: { type: 'number', unit: 'USD', meaning: 'The fund’s fair value of the holding.' },
      price: {
        type: 'number',
        nullable: true,
        meaning:
          'derived: value_usd over balance, in percent of principal. Null unless units is PA.',
      },
      coupon: {
        type: 'number',
        nullable: true,
        meaning: 'The annual coupon in percent, as the fund states it.',
      },
      maturity: {
        type: 'date',
        nullable: true,
        meaning: 'The maturity date, as the fund states it.',
      },
      asset_cat: {
        type: 'text',
        nullable: true,
        meaning: 'DBT for a debt security, LON for a loan.',
      },
      fair_value_level: {
        type: 'integer',
        nullable: true,
        meaning: 'How the fund valued it: 1 quoted, 2 from observable inputs, 3 by its own model.',
      },
      ...provenance('fund report as EDGAR serves it'),
    },
    [tables.spvHoldings.id],
    'a holding is written once, when its report is read.',
  ),
} satisfies Record<string, ExportTable>
