// The signal scorecard: how each registered series has related to the stocks it is expected to lead, and the forward calls.

export function registerSignalTools({ server, deps }: McpKit): void {
  server.registerTool(
    'get_signals',
    {
      title: 'Signal scorecard: each series against the stocks it should lead',
      description:
        'For every series the site registers (npm and PyPI downloads, the Ramp AI Index, OpenRouter share, GPU prices, latency-probe strain, open roles, launches, price cuts, filed revenue against press reports, grid load where the lab sites are, ERCOT large loads): ' +
        'the entity it measures, the tickers it is expected to lead, and per ticker and horizon (1, 5, 20, 60 trading days) an in-sample and a held-out (newest third) statistic. ' +
        'lead_lag: the correlation between the series’ change each period and the ticker’s return less SPY’s from the first session after the figure was public. ' +
        'event: the mean of that abnormal return from the close before each event. A series with pooled true has one result a horizon under ticker POOLED: every company’s events, each signed and measured on its own stock, averaged by calendar quarter. status thin means under min_sample and carries no number: say there is not enough history. ' +
        'tests counts every registered cell, a retired series’ included, with a result or not (results counts those with a held-out result); a p_value is uncorrected, so compare it with bonferroni_p (0.05 / tests) before calling anything significant. ' +
        'A series with retired set (date, reason, replaced_by) is no longer one we’d register: it stays, keeps running and counts in tests, so say it is retired when quoting it. frozen_at is the registration day of the wave that froze the series’ hold-out cut: in sample is what was public by then, everything later is held out. The harness reruns daily, so a p_value is the latest of repeated reads. ' +
        'families are the alpha program’s waves: each lists the cells (series, ticker, horizon, predicted direction: up, down, or either where only a relation was predicted) committed before they were run, and its own bonferroni_p over every one of those cells (tests), with or without a result; commit and pr are the git commit and pull request that registered it, so its cells can be checked against the repository (null until a new wave merges). A cell can clear its wave’s bar and not the all-tests bar. Each wave’s note says what a cell that holds does and doesn’t show (a cell that starts before an event holds the market’s own reaction to it, which is no lead), and superseded_by names the wave that replaced it. ' +
        'forward_calls are dated estimates of revenue, capex or remaining performance obligations, each with every method run and its inputs as they stood, never edited after it was recorded, and scored per method once a 10-Q or 10-K filed after it prints the actual (actual.in_range: inside the lowest-to-highest non-control estimate). Methods marked control use unrelated data on purpose. ' +
        'A pooled series also has permutation: its statistic recomputed with every event’s sign drawn again at random (draws times) on the same events and returns, and per horizon the share of draws at least as far from zero as the real result. It is a placebo that assumes nothing about the returns: quote it beside a pooled p_value. ' +
        'forward_scoreboard groups the methods by what they rest on (the company’s guidance, that guidance moved by a usual error, a series from outside the company, the company’s own past figures, controls) and gives, over settled calls, each kind’s median absolute error and how often it came closer than the company’s own past figures. A null there means under min_calls settled calls: say it is too early. ' +
        'Prices behind the statistics are licensed for internal use and never served. A research exercise, not investment advice. ' +
        PROVENANCE,
      annotations: READ_ONLY,
    },
    async () =>
      json(
        await deps.serve(
          'signals',
          (ctx) => querySignals(deps.db, ctx),
          () => signalsStamp(deps.db),
        ),
      ),
  )
}
