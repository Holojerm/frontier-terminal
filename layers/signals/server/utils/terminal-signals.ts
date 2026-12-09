// The /api/signals payload: the registry joined to the newest run's
// statistics, and the forward calls with their scores. It reads
// signal_results, signal_runs, forward_calls and forward_call_scores, never
// market_bars, so no price can reach it (layers/signals/test/signals-private.test.ts).

import { count } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import { familyViews } from '../signals/families'
import { forwardCallViews } from '../signals/forward-calls'
import {
  cellTickers,
  isPooled,
  SIGNAL_GROUPS,
  SIGNALS,
  sourceLabel,
  sourcePage,
} from '../signals/registry'
import { latestRun, type SeriesCoverage } from '../signals/run'
import { SERIES_FROZEN_AT } from '../signals/waves'

export const SIGNALS_METHOD =
  'For each series and each ticker it is expected to lead: the correlation between the series’ change each period and the ticker’s return over the next 1, 5, 20 and 60 trading days less SPY’s, measured from the first session after the figure was public. For event series (launches, price cuts, filings), the mean of that abnormal return from the close before each event. A pooled series (ticker POOLED) has one result a horizon over every company’s events, each signed and measured on its own stock, averaged within each calendar quarter and tested across quarters. Where a pooled series’ source says so, each event is dated to the session that first trades its earnings filing, from EDGAR’s acceptance time, and its return is less the equal-weight average of the other stocks we price in place of SPY’s. The newest third of each series is held out of sample, split on each ticker’s own history. For a series a wave registered, the split is frozen: in sample are the older two-thirds of what was public on the wave’s registration day (frozen_at), or the first in-sample minimum where that is more, and everything after is held out. A series in no wave splits again on every run. Figures older than a ticker’s price history are left out, and figures made public on the same day count as one. A source that restates its past is read as each figure was first released, where we hold the first release. tests counts every registered cell, a retired series’ included, with a result or not, and each wave’s tests counts its registered cells: the bars are 0.05 divided by those, so they are set when a cell is registered and don’t loosen while data is thin. results counts the held-out results with enough sample. The harness reruns daily and a held-out sample grows as data arrives, so each p is the latest of repeated reads; nothing stops at the first read under the bar, and a cell that held once and no longer does reads as not holding. Where returns overlap, a p-value’s sample is shrunk by as much of the overlap as the series’ own changes repeat. A pooled series also carries permutation: its statistic with every event’s sign drawn again at random, on the same events and returns, and the share of draws at least as far from zero as the real one. Prices are Databento daily closes, split-adjusted, without dividends, used internally and never published.'

export const FORWARD_CALLS_RULE =
  'Each call is dated and holds every method we ran, with its inputs as they stood, and is never edited. The first call on a company, metric and period stands, and a later one is not recorded; a call from a monthly print series counts apart from those resting on guidance. It is scored against the 10-Q or 10-K filed after it: each method’s error, and whether the actual landed between the lowest and highest non-control estimate. The scoreboard groups methods by what they rest on and counts a call once per kind: the median of its methods’ absolute errors. A kind’s error is shown once five calls that ran it have settled. Research, not investment advice.'

export const SIGNALS_CREDIT =
  'Market data: Databento (internal use). Only derived statistics are shown.'

/** The newest run's id and the forward calls and scores held, for the payload cache key. */
export async function signalsStamp(db: PipelineDb): Promise<string> {
  const [run, [calls], [scores]] = await Promise.all([
    latestRun(db),
    db.select({ n: count() }).from(tables.forwardCalls),
    db.select({ n: count() }).from(tables.forwardCallScores),
  ])
  return `${run?.id ?? 'none'}:${calls?.n ?? 0}:${scores?.n ?? 0}`
}

const statOf = (row: typeof tables.signalResults.$inferSelect | undefined): SignalStat =>
  row
    ? {
        status: row.status === 'ok' ? 'ok' : 'thin',
        n: row.n,
        estimate: row.estimate,
        t_stat: row.t_stat,
        p_value: row.p_value,
      }
    : { status: 'thin', n: 0, estimate: null, t_stat: null, p_value: null }

function entityLabel(kind: string, id: string): string {
  if (kind === 'lab') return labName(id)
  if (kind === 'grid') return GRID_AREAS.find((a) => a.ba === id)?.short ?? id
  if (kind === 'supplier') return PRINT_ENTITIES.find((e) => e.id === id)?.name ?? id
  if (kind === 'group') return SIGNAL_GROUPS[id] ?? id
  return id
}

export async function querySignals(db: PipelineDb, ctx: QueryContext): Promise<SignalsData> {
  const [run, results, forward] = await Promise.all([
    latestRun(db),
    db.select().from(tables.signalResults),
    forwardCallViews(db),
  ])
  let coverage: Record<string, SeriesCoverage> = {}
  try {
    coverage = run ? (JSON.parse(run.coverage) as Record<string, SeriesCoverage>) : {}
  } catch {
    coverage = {}
  }
  const key = (r: { series_id: string; ticker: string; horizon: number; sample: string }) =>
    `${r.series_id}|${r.ticker}|${r.horizon}|${r.sample}`
  const byKey = new Map(results.map((r) => [key(r), r]))

  const series: SignalSeriesView[] = SIGNALS.map((def) => {
    const cov = coverage[def.id]
    return {
      id: def.id,
      label: def.label,
      entity: { ...def.entity, label: entityLabel(def.entity.kind, def.entity.id) },
      tickers: [...def.tickers],
      pooled: isPooled(def),
      source: sourceLabel(def.source),
      page: sourcePage(def.source),
      transform: def.transform,
      frequency: def.frequency,
      test: def.test,
      history_from: def.history_from,
      frozen_at: SERIES_FROZEN_AT.get(def.id) ?? null,
      retired: def.retired
        ? {
            date: def.retired.date,
            reason: def.retired.reason,
            replaced_by: def.retired.replaced_by ?? null,
          }
        : null,
      observations: cov?.observations ?? 0,
      from: cov?.from ?? null,
      to: cov?.to ?? null,
      error: cov?.error ?? null,
      permutation: cov?.permutation ?? null,
      cells: cellTickers(def).flatMap((ticker) =>
        SIGNAL_HORIZONS.map((horizon: SignalHorizon) => ({
          ticker,
          horizon,
          in: statOf(byKey.get(key({ series_id: def.id, ticker, horizon, sample: 'in' }))),
          out: statOf(byKey.get(key({ series_id: def.id, ticker, horizon, sample: 'out' }))),
        })),
      ),
    }
  })

  // Every registered cell, retired series' too, with a result or not: a bar counted over
  // results alone starts loose and tightens as data arrives.
  const tests = series.reduce((n, s) => n + s.cells.length, 0)
  const heldOut = series.reduce(
    (n, s) => n + s.cells.filter((c) => c.out.status === 'ok').length,
    0,
  )
  const bonferroniP = tests > 0 ? 0.05 / tests : null
  return {
    as_of: run?.finished_at ?? null,
    computed_at: ctx.now().toISOString(),
    run: run
      ? {
          started_at: run.started_at,
          finished_at: run.finished_at,
          status: run.status === 'ok' ? 'ok' : 'failed',
          detail: run.detail,
        }
      : null,
    prices_through: run?.prices_through ?? null,
    tests,
    results: heldOut,
    bonferroni_p: bonferroniP,
    horizons: SIGNAL_HORIZONS,
    min_sample: MIN_SAMPLE,
    holdout: HOLDOUT_FRACTION,
    series,
    families: familyViews(series, bonferroniP),
    forward_calls: forward,
    forward_scoreboard: forwardScoreboard(forward),
    forward_rule: FORWARD_CALLS_RULE,
    method: SIGNALS_METHOD,
    credit: SIGNALS_CREDIT,
  }
}
