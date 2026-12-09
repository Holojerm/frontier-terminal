// The alpha program's waves (docs/alpha-waves.md): each wave's hypotheses,
// written down before the code that tests them, so the history shows what was
// predicted before any number came back. A wave is corrected as its own
// family over exactly these cells; the scorecard keeps the all-tests bar
// beside it. A registered hypothesis is never edited: a changed idea is a new
// wave, appended here and to waves.lock.json, which pins each wave's cells by
// hash with the commit that registered it (signals-lock.test.ts). A cell whose
// series is retired (registry.ts › retired) stays in its wave and its count.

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
  /**
   * What a reader has to know to read the wave's results right: what a cell
   * that holds does and doesn't say, and where the design is weak. Shown on
   * the wave's panel. It describes the wave and never changes a hypothesis.
   */
  note: string
  /**
   * The wave that asks the same question with a better measurement. A
   * replaced wave stays as registered and keeps running, so its record is
   * whole. It is shown after the others and says what replaced it.
   */
  superseded_by?: string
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
    note: 'Each quarter is dated at its 10-Q or 10-K, which comes a day to two weeks after the earnings release. These cells start after the market had the number. With 10 to 12 held-out quarters, a correlation has to reach about 0.8 to hold.',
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
    note: 'Monthly series with 9 to 13 held-out months, so a correlation has to reach about 0.8 to hold. Two series are weak: Lambda’s price moved in 5 of 36 months, and Anthropic’s incidents have too few months to test and the series doesn’t grow. The three Ramp cells wait for months: Ramp restates its past, so from 2026-12-03 each month counts only as its first release put it, and our record of first releases starts 2026-11-11.',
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
    note: 'The 5-day cell starts at the close before the release, so it holds the market’s own reaction to the news. The other three start after the release and are what follows it. We didn’t know which session traded each release, which is why the window is 5 days.',
    superseded_by: 'wave-release-timed',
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
    note: 'The 1-day cells are the market’s move on the session that first trades the release. That is a reaction to the news, and it leaves nothing to act on afterwards. The 20-day cells start at that session’s close and are what follows. We registered this wave after the first release wave had run, so its surprise cells sharpen that result and don’t confirm it afresh. The revision cells rest on about 65 events.',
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
    note: 'About 20 deals over 5 years. The 5-day cell starts at the close before the term sheet was filed, so it holds the market’s own reaction. The 20-day cell starts after it. Deals are priced the evening before they file, so some of the move can come before either.',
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
    note: 'No issuer has enough deals to test alone (a cell needs 8 in sample and 4 held out), so these cells stay empty.',
    superseded_by: 'wave-credit-pooled',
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
  {
    id: 'wave-xai-spacex',
    label: 'xAI hiring on SpaceX’s board',
    registered: '2026-12-09',
    doc: 'docs/alpha-waves.md#wave-xai-spacex-xai-hiring-on-spacexs-board',
    note: 'Wave 2’s xAI prediction on another count: xAI’s roles on SpaceX’s board from 2026-12-03, under SpaceX’s label, which also covers X. A new cell, not a continuation of wave 2’s, which stops at xAI’s own board’s last read. A monthly series needs about two and a half years before it can be tested.',
    hypotheses: [
      {
        series: 'hiring-open-roles-xai-spacex-monthly',
        tickers: ['NVDA', 'DELL', 'SMCI'],
        direction: 'up',
        horizons: MONTH,
      },
    ],
  },
]

/** The day each series' hold-out cut is frozen at: the earliest wave that registered it. */
export const SERIES_FROZEN_AT: ReadonlyMap<string, string> = (() => {
  const at = new Map<string, string>()
  for (const w of SIGNAL_WAVES) {
    for (const h of w.hypotheses) {
      const was = at.get(h.series)
      if (!was || w.registered < was) at.set(h.series, w.registered)
    }
  }
  return at
})()
