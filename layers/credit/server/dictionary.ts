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
      '2018-01-01 for the tracked companies. Every other issuer’s months fill in back to 2018 over the first days.',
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
}
