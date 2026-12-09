// The /api/signals payload: every registered series with its lead-lag and
// event-study record against the tickers it is expected to lead, and the
// forward calls. Statistics only. No price, return series or bar is ever part
// of it (layers/signals/test/signals-private.test.ts).

export const SIGNAL_HORIZONS = [1, 5, 20, 60] as const
export type SignalHorizon = (typeof SIGNAL_HORIZONS)[number]

/** Below these, a result reads "not enough history" instead of a number. */
export const MIN_SAMPLE = {
  lead_lag: { in: 20, out: 10 },
  event: { in: 8, out: 4 },
  /** Calendar quarters with an event, for a pooled series. */
  pooled: { in: 8, out: 4 },
} as const

/**
 * The ticker a pooled series' cells are filed under: one result a horizon over
 * every company's events, each measured on its own stock.
 */
export const POOLED_TICKER = 'POOLED'

/** The newest share of each series held out of sample. */
export const HOLDOUT_FRACTION = 1 / 3

/**
 * listed: a US symbol we price. supplier: a company listed only abroad (a Taiwan filer), by
 * its hardware-prints id. grid: a balancing authority by its EIA-930 code (ERCO, PJM, MISO).
 * group: several listed companies at once (a pooled series), by a short id.
 */
export type SignalEntityKind = 'lab' | 'listed' | 'site' | 'grid' | 'supplier' | 'group'
export type SignalTransform = 'level' | 'change' | 'share' | 'normalized'
export type SignalFrequency = 'daily' | 'weekly' | 'monthly' | 'event'
export type SignalTest = 'lead_lag' | 'event'

export interface SignalStat {
  status: 'ok' | 'thin'
  n: number
  /** lead_lag: correlation of the signal's change with the forward return. event: mean abnormal return. */
  estimate: number | null
  t_stat: number | null
  p_value: number | null
}

export interface SignalCell {
  ticker: string
  horizon: SignalHorizon
  in: SignalStat
  out: SignalStat
}

export interface SignalSeriesView {
  id: string
  label: string
  entity: { kind: SignalEntityKind; id: string; label: string }
  /** The stocks it is tested against. A pooled series has one cell a horizon, under POOLED_TICKER. */
  tickers: string[]
  pooled: boolean
  /** The table and recipe the series is read from, as a reader can look it up on /data. */
  source: string
  /** The page of the site that shows the data the series reads; null when none does. */
  page: { path: string; title: string } | null
  transform: SignalTransform
  frequency: SignalFrequency
  test: SignalTest
  /** When the source's history starts, as registered. */
  history_from: string
  /**
   * The registration day of the wave that froze this series' hold-out cut; null for a
   * series in no wave, whose newest third is held out as of each run.
   */
  frozen_at: string | null
  /** Set for a series no longer one we'd register. It keeps running and counting. */
  retired: { date: string; reason: string; replaced_by: string | null } | null
  /** What the last run read: observations (or events) and their span. */
  observations: number
  from: string | null
  to: string | null
  /** Set when the run couldn't read the series. */
  error: string | null
  /**
   * A pooled series' placebo on the real returns: its statistic with every
   * event's sign drawn again at random `draws` times. Each p is the share of
   * draws at least as far from zero as the real result, null where the sample
   * is too thin. Null for a series tested ticker by ticker, and before a run
   * has computed it.
   */
  permutation: {
    draws: number
    cells: { horizon: SignalHorizon; in: number | null; out: number | null }[]
  } | null
  cells: SignalCell[]
}

/** hand: registered in code and pinned by a lock test. The others record themselves daily. */
export type ForwardRule = 'hand' | 'guidance-bias' | 'prints-ratio'
export type ForwardMetric = 'revenue' | 'capex' | 'backlog'

/** One method's estimate, in USD. A range where the method gives one. */
export interface ForwardMethod {
  method: string
  value: number
  low: number | null
  high: number | null
  /** Uses an unrelated input on purpose: if it scores as well, the real input adds nothing. */
  control: boolean
}

/** An input as it stood when the call was recorded. value is null for a figure held under its source's terms. */
export interface ForwardInput {
  label: string
  value: number | null
  unit: string
  as_of: string | null
  source_url: string | null
}

/** A figure estimated before it is filed. Never edited once recorded. */
export interface ForwardCall {
  id: string
  rule: ForwardRule
  /** calibration: the inputs nearly fix the answer, so a hit proves little. */
  kind: 'forecast' | 'calibration'
  ticker: string
  metric: ForwardMetric
  fiscal_year: number
  fiscal_quarter: number | null
  period: { start: string; end: string }
  label: string
  /** The XBRL concepts that settle it, comma-separated, or `lab-revenue:<lab>`. */
  resolves_from: string
  methods: ForwardMethod[]
  inputs: ForwardInput[]
  note: string
  /** A date for a call registered in code, a timestamp for one a rule recorded. */
  recorded: string
}

/**
 * A call's title on the page. A prints-rule call is its own line beside the hand or guidance
 * call on the same company, metric and period (forward-calls.ts › callKey), so its title says
 * so: two rows both reading "Micron revenue, Q1 FY2027" looked like one call recorded twice.
 */
export function callTitle(c: Pick<ForwardCall, 'label' | 'rule'>): string {
  return c.rule === 'prints-ratio' ? `${c.label}, from monthly prints` : c.label
}

export interface ForwardCallMethod extends ForwardMethod {
  /** Percent off the actual, once it is filed. */
  error_pct: number | null
  /** Whether the actual fell inside this method's range; null for a single figure or before it's filed. */
  in_range: boolean | null
}

export interface ForwardCallView extends Omit<ForwardCall, 'methods'> {
  unit: 'USD'
  methods: ForwardCallMethod[]
  actual: {
    value: number
    filed: string
    form: string
    filing_url: string
    /** Inside the call's range: the lowest to the highest non-control method. */
    in_range: boolean
  } | null
}

export interface SignalsData extends Stamp {
  run: {
    started_at: string
    finished_at: string | null
    status: 'ok' | 'failed'
    detail: string | null
  } | null
  /** Newest US session the harness had a close for. */
  prices_through: string | null
  /**
   * Every registered cell, retired series' included, with a result or not: what 0.05 is
   * divided by. Fixed by what was registered, so the bar doesn't loosen while data is thin.
   */
  tests: number
  /** Held-out results with enough sample to compute. */
  results: number
  bonferroni_p: number | null
  horizons: readonly number[]
  min_sample: typeof MIN_SAMPLE
  holdout: number
  series: SignalSeriesView[]
  /** The alpha program's waves, each its own family beside the all-tests bar above. */
  families: SignalFamilyView[]
  forward_calls: ForwardCallView[]
  /** How each kind of method has scored over the settled calls (./forward-scoreboard.ts). */
  forward_scoreboard: ForwardScoreboard
  forward_rule: string
  method: string
  credit: string
}

/** One registered cell of a wave: a series, a ticker, a horizon and the sign it predicted. */
export interface SignalFamilyCell {
  series: string
  ticker: string
  horizon: SignalHorizon
  /** either: the wave predicted a relation and not its sign. */
  direction: 'up' | 'down' | 'either'
  /** The run's result for it; null while the series has no cell for that ticker. */
  cell: SignalCell | null
  /** The day its series was retired; null for a current one. It stays in the wave's count. */
  retired: string | null
}

/**
 * A wave of the alpha program, corrected as its own family: its hypotheses
 * were committed before they were run (layers/signals/server/signals/waves.ts).
 */
export interface SignalFamilyView {
  id: string
  label: string
  registered: string
  /** Where the wave is argued, in the repository. */
  doc: string
  /** What a cell that holds does and doesn't say, and where the wave's design is weak. */
  note: string
  /** The id of the wave that asks the same question with a better measurement; null for a current wave. */
  superseded_by: string | null
  /** Every cell the wave registered: the family's divisor. */
  tests: number
  /** Of those, the ones with a held-out result. */
  results: number
  bonferroni_p: number | null
  /** The commit and pull request that registered the wave (waves.lock.json); null until merged. */
  commit: string | null
  pr: number | null
  /** Registered cells that hold at the family's bar in the predicted direction. */
  holds: number
  /** Of those, the ones that also hold at the all-tests bar. */
  holds_all: number
  cells: SignalFamilyCell[]
}

/** Holds at `bonferroniP` (as signalCellHolds) with the held-out sign the wave predicted. */
export function signalFamilyCellHolds(c: SignalFamilyCell, bonferroniP: number | null): boolean {
  if (!c.cell || !signalCellHolds(c.cell, bonferroniP)) return false
  if (c.direction === 'either') return true
  const estimate = c.cell.out.estimate
  return estimate !== null && Math.sign(estimate) === (c.direction === 'up' ? 1 : -1)
}

/** Clears the Bonferroni bar out of sample, with the same sign in sample. */
export function signalCellHolds(cell: SignalCell, bonferroniP: number | null): boolean {
  return (
    bonferroniP !== null &&
    cell.out.status === 'ok' &&
    cell.in.status === 'ok' &&
    cell.out.p_value !== null &&
    cell.out.p_value < bonferroniP &&
    cell.out.estimate !== null &&
    cell.in.estimate !== null &&
    Math.sign(cell.out.estimate) === Math.sign(cell.in.estimate)
  )
}

/**
 * clears: at least one of its tests holds at the all-tests bar. wave: none does, but a
 * cell a current wave registered for it holds at that wave's bar (what the page's lede
 * reports). tested: it has a held-out number and holds at neither bar.
 * waiting: no test has the minimum sample yet, or the run couldn't read the series.
 */
export type SignalVerdict = 'clears' | 'wave' | 'tested' | 'waiting'

export interface SignalScorecardRow extends SignalSeriesView {
  verdict: SignalVerdict
  /**
   * The held-out result the row shows: the smallest p among the tests that hold, else the
   * smallest p of all its tests. Null while it waits.
   */
  best: SignalCell | null
}

export interface SignalScorecard {
  /** Series with a held-out number: those that clear first, then those that hold at a wave's bar, each run by smallest p. */
  tested: SignalScorecardRow[]
  /** Series without one, in registry order. */
  waiting: SignalScorecardRow[]
  /** Retired series, tested or not, in registry order. */
  retired: SignalScorecardRow[]
  counts: {
    total: number
    tested: number
    clears: number
    /** Hold at a current wave's bar only. */
    wave: number
    fails: number
    waiting: number
    /** Of the waiting, those the run couldn't read. */
    unread: number
    retired: number
  }
}

const smallestP = (cells: SignalCell[]): SignalCell | null =>
  cells.reduce<SignalCell | null>(
    (a, b) => (a === null || b.out.p_value! < a.out.p_value! ? b : a),
    null,
  )

/**
 * The page's lead count: the cells of the current waves that hold at their wave's bar, of
 * every cell those waves registered. The front page quotes the same count.
 */
export function registeredHolds(data: Pick<SignalsData, 'families'>): {
  holds: number
  cells: number
} {
  const current = data.families.filter((f) => !f.superseded_by)
  return {
    holds: current.reduce((n, f) => n + f.holds, 0),
    cells: current.reduce((n, f) => n + f.cells.length, 0),
  }
}

/** The scorecard's reading order. Every series lands in exactly one group. */
export function signalScorecard(
  data: Pick<SignalsData, 'series' | 'bonferroni_p'> & Partial<Pick<SignalsData, 'families'>>,
): SignalScorecard {
  // The cells current waves registered that hold at their wave's bar, by series.
  const waveHolds = new Map<string, SignalCell[]>()
  for (const f of data.families ?? []) {
    if (f.superseded_by) continue
    for (const c of f.cells) {
      if (!c.cell || !signalFamilyCellHolds(c, f.bonferroni_p)) continue
      waveHolds.set(c.series, [...(waveHolds.get(c.series) ?? []), c.cell])
    }
  }
  const all = data.series.map((s): SignalScorecardRow => {
    const scored = s.cells.filter((c) => c.out.status === 'ok' && c.out.p_value !== null)
    const holding = scored.filter((c) => signalCellHolds(c, data.bonferroni_p))
    const wave = waveHolds.get(s.id) ?? []
    if (holding.length) return { ...s, verdict: 'clears', best: smallestP(holding) }
    if (wave.length) return { ...s, verdict: 'wave', best: smallestP(wave) }
    return { ...s, verdict: scored.length ? 'tested' : 'waiting', best: smallestP(scored) }
  })
  const rows = all.filter((r) => !r.retired)
  const retired = all.filter((r) => r.retired)
  const byP = (a: SignalScorecardRow, b: SignalScorecardRow) =>
    a.best!.out.p_value! - b.best!.out.p_value!
  const clears = rows.filter((r) => r.verdict === 'clears').sort(byP)
  const wave = rows.filter((r) => r.verdict === 'wave').sort(byP)
  const fails = rows.filter((r) => r.verdict === 'tested').sort(byP)
  const waiting = rows.filter((r) => r.verdict === 'waiting')
  return {
    tested: [...clears, ...wave, ...fails],
    waiting,
    retired,
    counts: {
      total: rows.length,
      tested: clears.length + wave.length + fails.length,
      clears: clears.length,
      wave: wave.length,
      fails: fails.length,
      waiting: waiting.length,
      unread: waiting.filter((r) => r.error).length,
      retired: retired.length,
    },
  }
}
