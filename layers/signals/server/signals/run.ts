// One harness run: read the price panel and every registered series, score
// each against its tickers, and replace signal_results whole. A series that
// fails to load is recorded with its error and scored as nothing, never
// dropped from the page.

import { desc, max } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import {
  changesOf,
  eventDays,
  eventStudy,
  leadLag,
  PERMUTATION_DRAWS,
  pooledEventStudy,
  pooledPermutation,
  UNIVERSE,
  type PooledPermutation,
  resample,
  type CellResult,
  type Period,
} from './harness'
import { readPanel, type PricePanel } from './market'
import { pooledMeasure, SIGNALS, type SignalDef } from './registry'
import { createLoader } from './sources'
import { SERIES_FROZEN_AT } from './waves'

const BENCHMARK = 'SPY'

const PERIOD_OF: Record<Exclude<SignalFrequency, 'event'>, Period> = {
  daily: 'day',
  weekly: 'week',
  monthly: 'month',
}

export interface SeriesCoverage {
  observations: number
  from: string | null
  to: string | null
  error: string | null
  /** A pooled series' sign-shuffle placebo, per horizon (harness.ts › pooledPermutation). */
  permutation?: { draws: number; cells: PooledPermutation[] }
}

interface ScoredSeries {
  def: SignalDef
  coverage: SeriesCoverage
  cells: CellResult[]
}

/** Score one series. Pure given its loaded data and the panel. */
async function scoreSeries(
  def: SignalDef,
  load: ReturnType<typeof createLoader>,
  panel: PricePanel,
): Promise<ScoredSeries> {
  // A wave's series splits where it did when the wave was registered (harness › holdoutFrom).
  const frozen = SERIES_FROZEN_AT.get(def.id)
  try {
    const loaded = await load(def.source)
    if (loaded.kind === 'pooled') {
      const measure = pooledMeasure(def.source)
      if (!measure) throw new Error('a pooled series without an entry')
      const dates = loaded.events.map((e) => e.date).sort()
      const benchmark = measure.benchmark === 'universe' ? UNIVERSE : BENCHMARK
      return {
        def,
        coverage: {
          observations: loaded.events.length,
          from: dates[0] ?? null,
          to: dates.at(-1) ?? null,
          error: null,
          permutation: {
            draws: PERMUTATION_DRAWS,
            cells: pooledPermutation(
              loaded.events,
              panel,
              benchmark,
              measure.entry,
              def.id,
              PERMUTATION_DRAWS,
              frozen,
            ),
          },
        },
        cells: pooledEventStudy(loaded.events, panel, benchmark, measure.entry, frozen),
      }
    }
    if (loaded.kind === 'events') {
      const days = eventDays(loaded.events)
      return {
        def,
        coverage: {
          observations: days.length,
          from: days[0]?.date ?? null,
          to: days.at(-1)?.date ?? null,
          error: null,
        },
        cells: eventStudy(
          loaded.events,
          panel,
          def.tickers,
          BENCHMARK,
          def.signed ?? false,
          frozen,
        ),
      }
    }
    if (def.frequency === 'event') throw new Error('an event series read as points')
    const period = PERIOD_OF[def.frequency]
    const points = resample(loaded.points, period, def.aggregate ?? 'last')
    const changes = changesOf(points, def.transform, period, def.available_after_days)
    return {
      def,
      coverage: {
        observations: points.length,
        from: points[0]?.date ?? null,
        to: points.at(-1)?.date ?? null,
        error: null,
      },
      cells: leadLag(changes, panel, def.tickers, BENCHMARK, frozen),
    }
  } catch (error) {
    return {
      def,
      coverage: {
        observations: 0,
        from: null,
        to: null,
        error: error instanceof Error ? error.message : String(error),
      },
      cells: [],
    }
  }
}

interface RunReport {
  id: string
  series: number
  tests: number
  failed: string[]
  prices_through: string | null
  jumps: string[]
}

export async function runSignals(
  db: PipelineDb,
  deps: {
    ctx: QueryContext
    now: () => Date
    id: string
    /** The site's origin, for each result's source_url. */
    appUrl: string
    defs?: readonly SignalDef[]
  },
): Promise<RunReport> {
  const startedAt = deps.now().toISOString()
  const defs = deps.defs ?? SIGNALS
  const [panel, [through]] = await Promise.all([
    readPanel(db),
    db.select({ newest: max(tables.marketBars.date) }).from(tables.marketBars),
  ])
  const load = createLoader({ db, ctx: deps.ctx })
  const scored: ScoredSeries[] = []
  for (const def of defs) scored.push(await scoreSeries(def, load, panel))

  const runAt = deps.now().toISOString()
  const rows = scored.flatMap(({ def, cells }) =>
    cells.flatMap((cell) =>
      (['in', 'out'] as const).map((sample) => {
        const stat = cell[sample]
        return {
          series_id: def.id,
          ticker: cell.ticker,
          test: def.test,
          horizon: cell.horizon,
          sample,
          status: stat.status,
          n: stat.n,
          estimate: stat.estimate,
          t_stat: stat.t_stat,
          p_value: stat.p_value,
          from_date: stat.from,
          to_date: stat.to,
          source_url: `${deps.appUrl}/signals#${def.id}`,
          fetched_at: runAt,
        }
      }),
    ),
  )
  // Held-out results with enough sample. The bars divide by every registered cell instead
  // (terminal-signals.ts), so this is a count of results, kept on the run's row.
  const tests = rows.filter((r) => r.status === 'ok' && r.sample === 'out').length
  const coverage = Object.fromEntries(scored.map((s) => [s.def.id, s.coverage]))
  const failed = scored.filter((s) => s.coverage.error).map((s) => s.def.id)
  // The jumps stay in the task's own result and its log: a day's move is a
  // price, so it never goes into a row a route serves. reportJumps() spools
  // only how many there are.
  const detail = failed.length ? `couldn’t read ${failed.join(', ')}` : ''

  await runStatements(db, [
    db.delete(tables.signalResults),
    ...chunk(rows, rowsPerStatement(14)).map((group) =>
      db.insert(tables.signalResults).values(group),
    ),
    db.insert(tables.signalRuns).values({
      id: deps.id,
      started_at: startedAt,
      finished_at: runAt,
      status: 'ok',
      series: defs.length,
      tests,
      prices_through: through?.newest ?? null,
      detail: detail || null,
      coverage: JSON.stringify(coverage),
    }),
  ])
  return {
    id: deps.id,
    series: defs.length,
    tests,
    failed,
    prices_through: through?.newest ?? null,
    jumps: panel.jumps,
  }
}

/** Spooled when the panel holds an overnight move no known split explains. */
export const KIND_PRICE_JUMP = 'price_jump_unexplained'

/**
 * A spooled event lives OPS_EVENT_RETENTION_DAYS. While a jump's event is in the
 * spool the daily run says nothing more about it; once it is pruned and the jump is
 * still unexplained, the next run raises it again.
 */
export const JUMP_REPEAT_SECONDS = OPS_EVENT_RETENTION_DAYS * 24 * 60 * 60

export const jumpMarkerKey = (jump: string) => `signals:jump:${jump.replace(' ', ':')}`

/**
 * Tell the owner about the panel's unexplained jumps (market.ts › unexplainedJumps):
 * a split missing from KNOWN_SPLITS leaves every earlier close of that symbol
 * unadjusted, and every score against it wrong. One event covers the jumps not
 * reported yet, and a KV marker per jump holds its repeat. The event carries a
 * count; which symbol moved on which day is a price, so that goes to the log line
 * and the marker key, neither of which a route serves. Returns the jumps reported.
 */
export async function reportJumps(
  db: PipelineDb,
  marker: Pick<LockStore, 'get' | 'put'>,
  jumps: readonly string[],
  now: Date,
): Promise<string[]> {
  const unreported: string[] = []
  for (const jump of jumps) {
    if ((await marker.get(jumpMarkerKey(jump))) === null) unreported.push(jump)
  }
  if (unreported.length === 0) return []
  logEvent('warn', KIND_PRICE_JUMP, { jumps: unreported })
  const n = unreported.length
  await recordOpsEvent(db, {
    kind: KIND_PRICE_JUMP,
    detail: `${n} overnight move${n === 1 ? '' : 's'} in the signals price panel that no known split explains; the Worker log line of this kind names each symbol and date`,
    path: '/api/signals',
  })
  for (const jump of unreported) {
    await marker.put(jumpMarkerKey(jump), now.toISOString(), JUMP_REPEAT_SECONDS)
  }
  return unreported
}

/** The newest run, for the route's cache variant and the page. */
export async function latestRun(db: PipelineDb) {
  const [run] = await db
    .select()
    .from(tables.signalRuns)
    .orderBy(desc(tables.signalRuns.started_at))
    .limit(1)
  return run ?? null
}
