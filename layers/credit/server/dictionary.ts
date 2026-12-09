// The credit layer's tables in the data dictionary: what each export cannot say about itself.
// Part of DICTIONARY_ENTRIES (server/registries/dictionary.ts).

export const CREDIT_DICTIONARY: Readonly<Record<string, DictionaryEntry>> = {
  debt_offerings: {
    grain: 'One row per debt deal a company priced, from its own SEC filing.',
    cadence:
      'Hourly. We search EDGAR for new term sheets and 8-K pricing releases of the tracked companies, and one month of every issuer’s term sheets a run, back to 2018.',
    event: 'trade_date',
    knowledge: 'first_seen_at',
    cut: 'Rows with first_seen_at at or before as_of: each deal as we held it then. A deal backfilled from before our first read was read after it priced, so trade_date is when the market set its spread.',
    start:
      'Jan 1, 2018 for the tracked companies. Every other issuer’s months fill in back to 2018 over the first days.',
    joins: [{ column: 'ticker', to: 'your security master' }],
    feeds: ['credit'],
  },
  debt_tranches: {
    grain: 'One row per tranche of a deal in debt_offerings, which offering_id names.',
    cadence:
      'With debt_offerings. A derived spread is filled once the Treasury curve covers the day.',
    event: 'trade_date',
    knowledge: 'fetched_at',
    start: 'As debt_offerings.',
    joins: [{ column: 'ticker', to: 'your security master' }],
    feeds: ['credit'],
  },
  off_balance_obligations: {
    grain:
      'One row per off-balance-sheet obligation a filing states, per date: a company’s 10-Q, 10-K or 20-F can state several dates (a comparative year-end, a lease signed after the period).',
    cadence:
      'Hourly. We check a quarter of the companies’ EDGAR submissions feeds a run and read a few new filings, back to 2024.',
    event: 'as_of',
    knowledge: 'first_seen_at',
    cut: 'Rows with first_seen_at at or before as_of: each figure as we held it then. For a date stated by several filings, the first filed is the one /api/credit/obligations shows.',
    start: '10-Qs, 10-Ks and 20-Fs filed from Jan 1, 2024.',
    joins: [{ column: 'ticker', to: 'your security master' }],
    feeds: ['credit'],
  },
  capital_raises: {
    grain:
      'One row per raise a filing states. The filings of one deal share a series_key: a convertible priced in a release and closed in an 8-K, a private sale agreed and then closed, the same loan in two reports. Count each series once.',
    cadence:
      'Hourly. We check a quarter of the companies’ EDGAR submissions feeds a run for 8-Ks with Item 2.03 or 3.02 and prospectus supplements, and read a few, newest first, back to 2024.',
    event: 'date',
    knowledge: 'first_seen_at',
    cut: 'Rows with first_seen_at at or before as_of: each raise as we held it then. A raise backfilled from before our first read was read after its date.',
    start: '8-Ks and prospectus supplements filed from Jan 1, 2024.',
    joins: [{ column: 'ticker', to: 'your security master' }],
    feeds: ['credit'],
  },
  financing_lines: {
    grain:
      'One row per money-raising line of a cash-flow statement, per column, per filing: a comparative column restated in a later filing is its own row.',
    cadence:
      'Hourly. We check a quarter of the companies’ EDGAR submissions feeds a run for 10-Qs, 10-Ks and 20-Fs, and read a few, newest first, back to 2024.',
    event: 'period_end',
    knowledge: 'fetched_at',
    cut: 'Rows with fetched_at at or before as_of: each statement as we held it then. For a period several filings state, take the newest filed.',
    start:
      '10-Qs, 10-Ks and 20-Fs filed from Jan 1, 2024, with the comparative columns they print.',
    joins: [{ column: 'ticker', to: 'your security master' }],
    feeds: ['credit'],
  },
  atm_sales: {
    grain:
      'One row per sentence of a periodic report stating shares sold at the market in a period: the same sale restated in a later filing is its own row.',
    cadence:
      'Hourly, with financing_lines: the same 10-Qs, 10-Ks and 20-Fs, read a few a run, newest first, back to 2024.',
    event: 'period_end',
    knowledge: 'fetched_at',
    cut: 'Rows with fetched_at at or before as_of: each sale as we held it then.',
    start: '10-Qs, 10-Ks and 20-Fs filed from Jan 1, 2024.',
    joins: [{ column: 'ticker', to: 'your security master' }],
    feeds: ['credit'],
  },
  form_d_filings: {
    grain:
      'One row per Form D or D/A notice: an offering and its amendments share offering_key, and the newest states it.',
    cadence:
      'Hourly. We check the EDGAR submissions feeds of the private companies that file Form D and read new notices, back to 2024.',
    event: 'filed',
    knowledge: 'fetched_at',
    cut: 'Notices filed at or before as_of. A notice is filled in place when read, so fetched_at is the read, not the filing.',
    start: 'Form D notices filed from Jan 1, 2024.',
    joins: [],
    feeds: ['credit'],
  },
  spv_holdings: {
    grain:
      'One row per holding of a campus vehicle’s notes in one fund report: a fund, a note and a month’s end.',
    cadence:
      'Daily, we search EDGAR for the fund reports that name each vehicle. Hourly, we read a few of them, up to 12 per vehicle and period.',
    event: 'period',
    knowledge: 'fetched_at',
    cut: 'Holdings read at or before as_of.',
    start: 'Fund reports filed in the 200 days before the first search, 2026-12-09.',
    joins: [],
    feeds: ['credit'],
  },
}
