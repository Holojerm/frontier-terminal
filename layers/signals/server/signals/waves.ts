// The alpha program's waves (docs/alpha-waves.md): each wave's hypotheses,
// written down before the code that tests them, so the history shows what was
// predicted before any number came back. A wave is corrected as its own
// family over exactly these cells; the scorecard keeps the all-tests bar
// beside it. A registered hypothesis is never edited: a changed idea is a new
// wave.

export interface WaveHypothesis {
  /** A series id in the registry (./registry.ts). */
  series: string
  /** The tickers it should lead, each one of the series' own (POOLED_TICKER for a pooled series). */
  tickers: readonly string[]
  /**
   * up: a rise in the series comes before a rise in the ticker's abnormal return.
   * either: the sign wasn't predicted, so a cell holds on either one.
   */
  direction: 'up' | 'down' | 'either'
  /** The horizons the family counts, in trading days. */
  horizons: readonly SignalHorizon[]
}

export interface SignalWave {
  id: string
  label: string
  /** The day the hypotheses were committed, before any were run. */
  registered: string
  /** Where the wave is argued, in the repo. */
  doc: string
  hypotheses: readonly WaveHypothesis[]
}

const CAPEX_SUPPLIERS = ['NVDA', 'AVGO', 'AMD', 'ANET'] as const
const SLOW = [20, 60] as const
const MONTH = [20] as const

export const SIGNAL_WAVES: readonly SignalWave[] = [
  {
    id: 'wave-1',
    label: 'Wave 1: SEC filed facts',
    registered: '2026-11-23',
    doc: 'docs/alpha-waves.md#wave-1-sec-filed-facts',
    hypotheses: [
      // Hyperscaler capex growth is spending that lands as supplier revenue.
      {
        series: 'capex-hyperscalers-yoy',
        tickers: CAPEX_SUPPLIERS,
        direction: 'up',
        horizons: SLOW,
      },
      { series: 'capex-orcl-yoy', tickers: CAPEX_SUPPLIERS, direction: 'up', horizons: SLOW },
      // Backlog growth is revenue already contracted; the question is whether it
      // carries past the filing day.
      { series: 'rpo-msft', tickers: ['MSFT', 'NVDA'], direction: 'up', horizons: SLOW },
      { series: 'rpo-googl', tickers: ['GOOGL', 'NVDA'], direction: 'up', horizons: SLOW },
      { series: 'rpo-amzn', tickers: ['AMZN', 'NVDA'], direction: 'up', horizons: SLOW },
      { series: 'rpo-orcl', tickers: ['ORCL', 'NVDA'], direction: 'up', horizons: SLOW },
      { series: 'rpo-hpe', tickers: ['HPE'], direction: 'up', horizons: SLOW },
      { series: 'rpo-cien', tickers: ['CIEN'], direction: 'up', horizons: SLOW },
    ],
  },
  {
    id: 'wave-2',
    label: 'Wave 2: the Internet Archive histories',
    registered: '2026-12-01',
    doc: 'docs/alpha-waves.md#wave-2-the-internet-archive-histories',
    hypotheses: [
      // A lab that is hiring faster is growing, which its backers and suppliers see later.
      // By month, back to 2023 on the Archive's copies of each board. Twenty sessions only:
      // at sixty a monthly series' returns overlap three deep and leave about four held out.
      {
        series: 'hiring-open-roles-anthropic-monthly',
        tickers: ['ANT', 'AMZN', 'GOOGL', 'AVGO'],
        direction: 'up',
        horizons: MONTH,
      },
      {
        series: 'hiring-open-roles-openai-monthly',
        tickers: ['MSFT', 'ORCL', 'NVDA', 'CRWV'],
        direction: 'up',
        horizons: MONTH,
      },
      {
        series: 'hiring-open-roles-google-monthly',
        tickers: ['GOOGL', 'AVGO', 'MRVL'],
        direction: 'up',
        horizons: MONTH,
      },
      {
        series: 'hiring-open-roles-xai-monthly',
        tickers: ['NVDA', 'DELL', 'SMCI'],
        direction: 'up',
        horizons: MONTH,
      },
      // More incidents can mean demand past capacity, good for the compute suppliers, or
      // outages that cost customers. The sign is open, so either holds.
      {
        series: 'incidents-monthly-openai',
        tickers: ['MSFT', 'ORCL', 'NVDA', 'CRWV'],
        direction: 'either',
        horizons: MONTH,
      },
      {
        series: 'incidents-monthly-anthropic',
        tickers: ['ANT', 'AMZN', 'GOOGL', 'AVGO'],
        direction: 'either',
        horizons: MONTH,
      },
      // A rental price that rises says GPUs are short, which is demand for the chip maker
      // and pricing power for the clouds that rent them.
      {
        series: 'gpu-h100-lambda-archived',
        tickers: ['NVDA', 'CRWV', 'NBIS', 'ORCL'],
        direction: 'up',
        horizons: MONTH,
      },
      // More businesses paying for AI is revenue for the clouds that sell it.
      {
        series: 'ramp-ai-index-overall',
        tickers: ['MSFT', 'GOOGL', 'AMZN'],
        direction: 'up',
        horizons: MONTH,
      },
    ],
  },
  {
    id: 'wave-release',
    label: 'Earnings release: revenue against guidance, pooled',
    registered: '2026-12-01',
    doc: 'docs/alpha-waves.md#wave-release-revenue-against-guidance-pooled',
    hypotheses: [
      // A company that beats its revenue guidance by more than it usually does rises into
      // the release. Five sessions from the close before it cover a release before the open
      // or after the close.
      {
        series: 'release-surprise-revenue',
        tickers: [POOLED_TICKER],
        direction: 'up',
        horizons: [5],
      },
      // And keeps rising once the release has traded: the part a reader could act on.
      {
        series: 'release-drift-revenue',
        tickers: [POOLED_TICKER],
        direction: 'up',
        horizons: [5, 20, 60],
      },
    ],
  },
  {
    id: 'wave-release-timed',
    label: 'Earnings release, timed: surprise and guidance revisions',
    registered: '2026-12-01',
    doc: 'docs/alpha-waves.md#wave-release-timed-surprise-and-guidance-revisions',
    hypotheses: [
      // The same surprise as wave-release, on the one session that first trades it and
      // less the other stocks we price. Registered after wave-release's first run, so its
      // reaction cell sharpens a result already seen and doesn't confirm it afresh.
      {
        series: 'release-timed-surprise-revenue',
        tickers: [POOLED_TICKER],
        direction: 'up',
        horizons: [1],
      },
      {
        series: 'release-timed-drift-revenue',
        tickers: [POOLED_TICKER],
        direction: 'up',
        horizons: [20],
      },
      // A company that raises the revenue it guided for a period rises that session, and
      // one that cuts it falls. Whether either carries past the close is the open question.
      {
        series: 'guidance-revision-revenue',
        tickers: [POOLED_TICKER],
        direction: 'up',
        horizons: [1],
      },
      {
        series: 'guidance-revision-drift-revenue',
        tickers: [POOLED_TICKER],
        direction: 'up',
        horizons: [20],
      },
    ],
  },
  {
    id: 'wave-credit-pooled',
    label: 'Credit: new-issue repricing, pooled',
    registered: '2026-12-01',
    doc: 'docs/credit-rerating.md#the-signal',
    hypotheses: [
      // The same prediction as wave-credit below, over every priced issuer at once: no one
      // issuer has the deals to test alone. Five sessions from the close before the term
      // sheet cover a filing before the open or after the close.
      {
        series: 'credit-reprice-pooled',
        tickers: [POOLED_TICKER],
        direction: 'down',
        horizons: [5],
      },
      // And keeps falling once the term sheet has traded for a session.
      {
        series: 'credit-reprice-drift-pooled',
        tickers: [POOLED_TICKER],
        direction: 'down',
        horizons: [20],
      },
    ],
  },
  {
    id: 'wave-credit',
    label: 'Credit: new-issue repricing',
    registered: '2026-11-29',
    doc: 'docs/credit-rerating.md#the-signal',
    hypotheses: [
      // A company whose new notes price wider at five years than its last deal is being
      // charged more for its credit, and its stock should do worse after the term sheet is
      // public. The series is the 5-year spread change, so a rise leads a fall.
      ...(['ORCL', 'META', 'AMZN', 'AVGO'] as const).map((t) => ({
        series: `credit-reprice-${t.toLowerCase()}`,
        tickers: [t],
        direction: 'down' as const,
        horizons: [1, 5, 20] as const,
      })),
    ],
  },
]
