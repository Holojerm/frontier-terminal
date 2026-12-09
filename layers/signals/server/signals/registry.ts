// The signal registry: one entry per series the harness scores against the tickers it is
// expected to lead. A new dataset adds one entry here, with a `source` the loaders in
// ./sources.ts already read, or a new source kind there. Every ticker must be one market.ts
// pulls (MARKET_SYMBOLS), and every series attaches to a lab, a listed company or a site
// (layers/signals/test/signals-registry.test.ts).
//
// Sources other layers own are registered by id only: the npm and PyPI recipes and their
// derived series (layers/adoption/server/recipes/download-series.ts) and the probe rollups
// (pipeline/probes/, probe_days).

import { NPM_FIRST_DAY } from '../../../adoption/server/recipes/npm-downloads'
import { PYPI_FIRST_DAY } from '../../../adoption/server/recipes/pypi-downloads'
import { FOREIGN_FILERS } from '../../../companies/server/calls/actuals'
import { curatedCalls } from '../../../companies/server/calls/curated'
import { TERM_SHEET_TICKERS } from '../../../credit/server/spreads'
import type { FiledGrowthFiler } from './filed-growth'
import type { EventEntry } from './harness'
import { FILED_GROWTH_SIGNALS } from './filed-growth-signals'
import { MARKET_SYMBOLS } from './market'

export type SignalSource =
  /**
   * recipe_observations rows of one recipe and key. With `first_published`,
   * for a source that restates its past (the Ramp AI Index): each period at
   * the value its first release gave it, public the day we first read that
   * release, from the vintages the recipe keeps (`<key>@<date first seen>`).
   * Periods already out in the oldest vintage have no first value on record
   * and are left out.
   */
  | { kind: 'recipe'; recipe: string; key?: string; first_published?: boolean }
  /** A derived download series by its DOWNLOAD_SERIES id (layers/adoption/server/recipes/download-series.ts): normalized by the control basket, or a lab's SDK share. */
  | { kind: 'download_series'; id: string }
  /** probe_days at the pinned placement: the strained share, (rate_limited + failed) / probes. */
  | { kind: 'probe_days'; lab: LabId }
  /** OpenRouter's weekly token share for one lab (terminal-rankings.ts › rankingWeeks). */
  | { kind: 'openrouter_share'; lab: LabId }
  /** The daily GPU history behind /api/gpu-prices: the cross-provider median list price, or the spot share's midpoint. */
  | { kind: 'gpu'; gpu: 'H100' | 'B200'; metric: 'median' | 'spot_share' }
  /**
   * Open roles on the lab's job board, from the history behind /api/hiring/history.
   * With `archived`, the Internet Archive's copies of the board come first, up to the
   * week before our first read: the count a copy shows was public the day it was taken.
   */
  | {
      kind: 'hiring'
      lab: LabId
      archived?: boolean
      /** earlier: the board the lab's roles moved off (earlier_board), up to its last read. */
      board?: 'earlier'
    }
  /**
   * Incidents a lab's status feed listed, per month, from the Internet Archive's copies
   * (archived_incidents). Only months reached in full, and none from the month we began
   * reading the feed ourselves, though /api/incidents runs the series on through our reads.
   */
  | { kind: 'archived_incidents'; lab: LabId }
  /** One provider's on-demand price for a GPU on the Internet Archive's copies of its price page (archived_gpu_prices). */
  | { kind: 'archived_gpu'; provider: string; gpu: 'H100' | 'B200' }
  /** A new model on the lab's price list: model-floor alerts. */
  | { kind: 'launches'; lab: LabId }
  /** A listed model's input price moving on the lab's price list (changes on `model`). */
  | { kind: 'price_changes'; lab: LabId; direction: 'cut' | 'raise' }
  /** Each filed revenue period the press had reported first, signed by whether the filing beat the reports. */
  | { kind: 'revenue_vs_reported'; lab: LabId }
  /** EIA-930 demand on one balancing authority (grid_load_days): each whole month's or week's average load against a year before. */
  | { kind: 'grid_load'; ba: string; period: 'month' | 'week' }
  /** ERCOT's large-load figures (ercot_large_load_facts), each month as the first report that states it put it. */
  | { kind: 'ercot_large_loads'; metric: 'observed_peak_mw' | 'approved_to_energize_mw' }
  /**
   * A print series (hardware_prints) in one window: the year-on-year change its
   * first release stated, or with `yoy: 'derived'` (a source that states none)
   * the change we compute from the values as they stood when the month was public.
   */
  | { kind: 'prints'; series: PrintSeries; entity: string; window?: PrintWindow; yoy?: 'derived' }
  /** Each filing that settles a company's call guidance (guidance_resolutions), signed: the error against the guided midpoint, positive for a beat. Retired series only. */
  | { kind: 'guidance_surprise'; ticker: string; metric?: 'capex' }
  /**
   * Revenue against call guidance for every company in `tickers`, pooled: one
   * event a company a release, dated the earnings 8-K, its error less the
   * company's usual one (./release-surprise.ts). `entry` is where the return
   * starts: the close before the release date, or the close of the session after it.
   * With `timed`, each event is dated to the session that first trades the release, from
   * EDGAR's acceptance time, and a release with no time on record is left out.
   * `benchmark: 'universe'` measures against every other stock we price in place of SPY.
   */
  | ({ kind: 'release_surprise'; metric: 'revenue'; timed?: boolean } & PooledMeasure)
  /**
   * Revenue guidance raised or cut for every company in `tickers`, pooled: one
   * event a company a call, the guided midpoint against the one it gave for
   * the same period on the call before, dated to the session that first
   * trades the earnings filing (./release-surprise.ts).
   */
  | ({ kind: 'guidance_revision'; metric: 'revenue' } & PooledMeasure)
  /**
   * New-issue repricing for every company in `tickers`, pooled: each term
   * sheet's 5-year spread less its issuer's last deal's, dated its filing day,
   * on the issuer's own stock (layers/credit › repriceEvents).
   */
  | ({ kind: 'credit_reprice_pooled' } & PooledMeasure)
  /** A listed company's job board (listed_hiring_reads): every open role, or its data-center roles. */
  | { kind: 'listed_hiring'; board: string; metric: 'total' | 'datacenter' }
  /**
   * A filer's quarterly figure on a lab as first filed: the 3-month facts on
   * `member` (filed_facts), and before it tagged them the same figure read
   * from its words (filed_text_facts › text_metric). Public on its filing date.
   */
  | {
      kind: 'filed_quarters'
      ticker: string
      concept: string
      member: string
      text_metric?: string
    }
  /**
   * A recipe's quarterly figure as the log change on the quarter before.
   * Public on payload.released where the row has it, else lag_days after the
   * quarter's end.
   */
  | { kind: 'quarterly_growth'; recipe: string; key: string; lag_days: number }
  /** A published rate limit or spend cap raised: archived copies of the page (archived_rate_limits), then the live limits recipe. */
  | { kind: 'limit_raises'; recipe: string }
  /** A tracked company's term sheets (debt_offerings): each one's 5-year spread less its last deal's, dated its filing day. */
  | { kind: 'credit_reprice'; ticker: string }
  /**
   * Filers' total line (filed_facts, no member), each quarter as first filed:
   * a flow's 3-month figure or a balance at the quarter's end, summed like for
   * like across filers, as log growth on a year or a quarter before. Public
   * on the filing date (./filed-growth.ts).
   */
  | {
      kind: 'filed_growth'
      filers: readonly FiledGrowthFiler[]
      measure: 'flow' | 'balance'
      versus: 'year' | 'quarter'
    }

/** What every pooled source states: whose events, where each return starts and what it is measured against. */
export interface PooledMeasure {
  tickers: readonly string[]
  entry: EventEntry
  /** Absent: SPY. */
  benchmark?: 'universe'
}

export interface SignalDef {
  /** Stable: results, exports and links key on it. Never reuse a retired id. */
  id: string
  label: string
  entity: { kind: SignalEntityKind; id: string }
  /** The tickers the series is expected to lead. Each one is a test, so keep the list short. */
  tickers: readonly string[]
  source: SignalSource
  transform: SignalTransform
  frequency: SignalFrequency
  /**
   * lead_lag correlates each period's change with forward returns. event
   * averages the abnormal return around each event; `signed` multiplies it by
   * the sign of the event's value first.
   */
  test: SignalTest
  signed?: boolean
  /** How a daily source folds into the series' period: summed (flows), averaged, or its last value (levels). */
  aggregate?: 'sum' | 'mean' | 'last'
  /**
   * Days after a period ends before its value is public. A return is measured
   * from the first session after that, so the test never reads a number
   * before anyone could have.
   */
  available_after_days: number
  /** When the source's history starts. */
  history_from: string
  /**
   * Set when the series is no longer one we'd register. It stays in the registry and keeps
   * running, so its results stay on the page (folded) and its cells stay in the all-tests
   * count. A retired id is never reused or removed (signals-lock.test.ts).
   */
  retired?: SignalRetirement
}

export interface SignalRetirement {
  date: string
  reason: string
  /** The series that asks the question now, when one does. */
  replaced_by?: string
}

/** The listed companies each lab's series are tested against: its own listing, then its closest ties in /api/listed. */
export const LAB_TICKERS: Readonly<Partial<Record<LabId, readonly string[]>>> = {
  anthropic: ['ANT', 'AMZN', 'GOOGL', 'AVGO'],
  openai: ['MSFT', 'ORCL', 'NVDA', 'CRWV'],
  google: ['GOOGL', 'AVGO', 'MRVL'],
  meta: ['META', 'AMD', 'NBIS'],
  xai: ['NVDA', 'DELL', 'SMCI'],
  mistral: ['NVDA'],
  deepseek: ['NVDA', 'AVGO'],
}

const lab = (id: LabId) => ({ kind: 'lab' as const, id })
const tickersOf = (id: LabId): readonly string[] => LAB_TICKERS[id] ?? []

/** A share needs every core SDK: the newest of the four on npm is @google/genai. */
const NPM_SHARE_FROM = NPM_FIRST_DAY['npm-google-genai']

/** npm downloads divided by the non-AI control basket, so a registry-wide swing cancels out. */
const npm = (recipe: keyof typeof NPM_FIRST_DAY, labId: LabId, label: string): SignalDef => ({
  id: recipe,
  label,
  entity: lab(labId),
  tickers: tickersOf(labId),
  source: { kind: 'download_series', id: `${recipe}-normalized` },
  transform: 'normalized',
  frequency: 'weekly',
  test: 'lead_lag',
  aggregate: 'sum',
  available_after_days: 1,
  history_from: NPM_FIRST_DAY[recipe],
})

/** A lab's core SDK as a share of the tracked labs' core SDKs on one registry. */
const sdkShare = (recipe: string, labId: LabId, label: string, from: string): SignalDef => ({
  id: `${recipe}-share`,
  label,
  entity: lab(labId),
  tickers: tickersOf(labId),
  source: { kind: 'download_series', id: `${recipe}-share` },
  transform: 'share',
  frequency: 'weekly',
  test: 'lead_lag',
  aggregate: 'mean',
  available_after_days: 1,
  history_from: from,
})

/** As on npm: the newest of the five core SDKs on PyPI is google-genai. */
const PYPI_SHARE_FROM = PYPI_FIRST_DAY['pypi-google-genai']

const pypi = (recipe: keyof typeof PYPI_FIRST_DAY, labId: LabId, label: string): SignalDef => ({
  id: recipe,
  label,
  entity: lab(labId),
  tickers: tickersOf(labId),
  source: { kind: 'recipe', recipe },
  transform: 'level',
  frequency: 'weekly',
  test: 'lead_lag',
  aggregate: 'sum',
  available_after_days: 1,
  history_from: PYPI_FIRST_DAY[recipe],
})

const ramp = (key: string, labId: LabId, label: string): SignalDef => ({
  id: `ramp-ai-index-${key}`,
  label,
  entity: lab(labId),
  tickers: tickersOf(labId),
  // Ramp restates past months between releases, so today's history isn't what anyone
  // could have read then. Each month counts at its first release, and the vintages
  // that record those start with our first read on 2026-11-11.
  source: { kind: 'recipe', recipe: 'ramp-ai-index', key, first_published: true },
  transform: 'share',
  frequency: 'monthly',
  test: 'lead_lag',
  // The fallback only: a first-published month is public the day we read its release.
  available_after_days: 20,
  history_from: '2026-11-11',
})

const openrouter = (labId: LabId, label: string): SignalDef => ({
  id: `openrouter-share-${labId}`,
  label,
  entity: lab(labId),
  tickers: tickersOf(labId),
  source: { kind: 'openrouter_share', lab: labId },
  transform: 'share',
  frequency: 'weekly',
  test: 'lead_lag',
  available_after_days: 1,
  history_from: '2025-08-01',
})

const probes = (labId: LabId, label: string): SignalDef => ({
  id: `probes-strain-${labId}`,
  label,
  entity: lab(labId),
  tickers: tickersOf(labId),
  source: { kind: 'probe_days', lab: labId },
  transform: 'share',
  frequency: 'weekly',
  test: 'lead_lag',
  aggregate: 'last',
  available_after_days: 1,
  history_from: '2026-11-21',
})

const hiring = (labId: LabId, label: string): SignalDef => ({
  id: `hiring-open-roles-${labId}`,
  label,
  entity: lab(labId),
  tickers: tickersOf(labId),
  source: { kind: 'hiring', lab: labId },
  transform: 'level',
  frequency: 'weekly',
  test: 'lead_lag',
  aggregate: 'last',
  available_after_days: 1,
  history_from: '2026-08-25',
})

/**
 * Open roles by month, back through the Internet Archive's copies of the board
 * (2023 on). The copies are too far apart for a weekly chain, so the series is
 * each month's last count. The weekly series above stays the live record.
 */
const hiringMonthly = (labId: LabId, label: string): SignalDef => ({
  ...hiring(labId, label),
  id: `hiring-open-roles-${labId}-monthly`,
  source: { kind: 'hiring', lab: labId, archived: true },
  frequency: 'monthly',
  history_from: '2023-01-01',
})

/**
 * Incidents a lab's status feed listed each month, on the Internet Archive's
 * copies. A count can be zero, so the change is a difference. The sign is
 * open: strain can mean demand past capacity or an outage that costs customers.
 */
const archivedIncidents = (labId: LabId, label: string, from: string): SignalDef => ({
  id: `incidents-monthly-${labId}`,
  label,
  entity: lab(labId),
  tickers: tickersOf(labId),
  source: { kind: 'archived_incidents', lab: labId },
  transform: 'share',
  frequency: 'monthly',
  test: 'lead_lag',
  aggregate: 'last',
  available_after_days: 0,
  history_from: from,
})

/**
 * Lambda's H100 price on the Internet Archive's copies of its price page. One
 * provider alone: a median over sparse copies would move when a provider's
 * copies start or stop. It ends where the live price record begins.
 */
const lambdaH100: SignalDef = {
  id: 'gpu-h100-lambda-archived',
  label: 'Lambda H100 on-demand price, archived copies',
  entity: { kind: 'listed', id: 'NVDA' },
  tickers: ['NVDA', 'CRWV', 'NBIS', 'ORCL'],
  source: { kind: 'archived_gpu', provider: 'lambda', gpu: 'H100' },
  transform: 'level',
  frequency: 'monthly',
  test: 'lead_lag',
  aggregate: 'last',
  available_after_days: 0,
  history_from: '2023-05-01',
}

/** The share of US businesses on Ramp paying for any AI product, against the three clouds that sell it. */
const rampOverall: SignalDef = {
  ...ramp('overall', 'openai', 'Ramp AI Index, any AI product'),
  entity: { kind: 'group', id: 'ramp-businesses' },
  tickers: ['MSFT', 'GOOGL', 'AMZN'],
}

/**
 * Launches and price cuts run from the archived price lists (each lab's
 * first archive era, pipeline/archive/eras.ts) to 2026-08-25, then from the
 * live record. An archived event is dated by the lab's release note where one
 * names it, else at the copy before it, keeping the gap between the copies;
 * the harness scores a gap wider than two days only at the 20- and 60-session
 * horizons (harness.ts › maxWindowDays).
 */
const launches = (labId: LabId, label: string, from: string): SignalDef => ({
  id: `launches-${labId}`,
  label,
  entity: lab(labId),
  tickers: tickersOf(labId),
  source: { kind: 'launches', lab: labId },
  transform: 'level',
  frequency: 'event',
  test: 'event',
  available_after_days: 0,
  history_from: from,
})

const priceCuts = (labId: LabId, label: string, from: string): SignalDef => ({
  id: `price-cuts-${labId}`,
  label,
  entity: lab(labId),
  tickers: tickersOf(labId),
  source: { kind: 'price_changes', lab: labId, direction: 'cut' },
  transform: 'level',
  frequency: 'event',
  test: 'event',
  available_after_days: 0,
  history_from: from,
})

/**
 * What a hyperscaler files about a lab, quarter by quarter, as first filed.
 * Microsoft has tagged its OpenAI line since its 10-Q for the quarter to
 * 2024-09-30; Amazon tagged Anthropic from 2026, and its words carry the
 * quarters before. Thin for years: a quarter is one point.
 */
const filedQuarters = (
  id: string,
  label: string,
  labId: LabId,
  ticker: string,
  source: Extract<SignalSource, { kind: 'filed_quarters' }>,
  from: string,
): SignalDef => ({
  id,
  label,
  entity: lab(labId),
  tickers: [ticker],
  source,
  transform: 'change',
  frequency: 'monthly',
  test: 'lead_lag',
  aggregate: 'last',
  available_after_days: 0,
  history_from: from,
})

const gpu = (
  id: string,
  label: string,
  g: 'H100' | 'B200',
  metric: 'median' | 'spot_share',
): SignalDef => ({
  id,
  label,
  entity: { kind: 'listed', id: 'NVDA' },
  tickers: ['NVDA', 'CRWV', 'NBIS', 'ORCL'],
  source: { kind: 'gpu', gpu: g, metric },
  transform: metric === 'median' ? 'level' : 'share',
  frequency: 'weekly',
  test: 'lead_lag',
  aggregate: 'last',
  available_after_days: 1,
  history_from: '2026-11-07',
})

/**
 * The listed companies tied to the lab sites in each balancing authority
 * (power_site_ties, placed by /api/grid-load): utilities, generators, equipment
 * makers and hosts. WMB and BE aren't here: Meta Prometheus's plant is behind
 * the meter, and no page names a grid for Stargate New Mexico.
 */
const GRID_TICKERS: Readonly<Record<string, readonly string[]>> = {
  ERCO: ['GEV', 'CIFR'],
  PJM: ['AEP'],
  MISO: ['DTE', 'WEC', 'ETR'],
  NYIS: ['WULF'],
  AZPS: ['PNW'],
}

/**
 * A grid's average load against the same month (or the week 52 weeks) before:
 * the change itself, so seasons cancel. EIA posts each day's hours within a
 * day or two. It also revises past days, and grid_load_days keeps only the
 * newest value, so this history is retrospective: not quite what was posted
 * then. The source label says so. In no wave.
 */
const gridLoad = (ba: string, short: string, period: 'month' | 'week'): SignalDef => ({
  id: `grid-load-${ba.toLowerCase()}-${period === 'month' ? 'monthly' : 'weekly'}-yoy`,
  label: `${short} grid load against a year before, ${period === 'month' ? 'monthly' : 'weekly'}`,
  entity: { kind: 'grid', id: ba },
  tickers: GRID_TICKERS[ba] ?? [],
  source: { kind: 'grid_load', ba, period },
  transform: 'change',
  frequency: period === 'month' ? 'monthly' : 'weekly',
  test: 'lead_lag',
  aggregate: 'last',
  available_after_days: 2,
  // The first whole month with a year before it (the files start in 2018).
  history_from: '2019-01-01',
})

/**
 * ERCOT's large-load figures as first stated. ERCOT posts its Monthly
 * Operational Overview with each Board meeting, 15 to 22 days after the month.
 */
const ercot = (
  metric: 'observed_peak_mw' | 'approved_to_energize_mw',
  label: string,
): SignalDef => ({
  id: metric === 'observed_peak_mw' ? 'ercot-large-load-observed' : 'ercot-large-load-approved',
  label,
  entity: { kind: 'grid', id: 'ERCO' },
  tickers: GRID_TICKERS.ERCO!,
  source: { kind: 'ercot_large_loads', metric },
  transform: 'level',
  frequency: 'monthly',
  test: 'lead_lag',
  aggregate: 'last',
  available_after_days: 23,
  history_from: '2025-04-01',
})

/**
 * Korea's HS 8542 exports from UN Comtrade, with the year-on-year change we
 * compute from the values. Each month is dated public at the lastReleased of
 * its dataset, since the figure we hold is the one Comtrade serves now. Korea
 * is released in yearly batches, and 2014 to 2022 were re-released in 2024 and
 * 2025, so most of the history shares a few public days; the harness shrinks
 * such a sample to its independent returns and reports it thin until monthly
 * releases build up. available_after_days is the fallback for a month with no
 * release time: the shortest lag getDA shows from a month’s end to its
 * lastReleased (90 days, December 2013).
 */
const krHs8542: SignalDef = {
  id: 'kr-hs8542-exports',
  label: 'Korea HS 8542 exports (UN Comtrade), month, year on year',
  entity: { kind: 'supplier', id: 'kr-semiconductors' },
  tickers: ['MU', 'NVDA'],
  source: {
    kind: 'prints',
    series: 'kr_hs8542_exports',
    entity: 'kr-semiconductors',
    window: 'month',
    yoy: 'derived',
  },
  transform: 'change',
  frequency: 'monthly',
  test: 'lead_lag',
  aggregate: 'last',
  available_after_days: 90,
  // The first change needs January 2013 as its base.
  history_from: '2014-01-01',
}

/**
 * A Taiwan company's monthly revenue as first released, read as the
 * year-on-year change the release states. Revenue is due by the 10th of the
 * next month (Securities and Exchange Act art. 36), and TSMC files its 6-K the
 * same day, so a month is public 10 days after it ends.
 */
const twRevenue = (entity: (typeof PRINT_ENTITIES)[number]): SignalDef => ({
  id: `tw-revenue-${entity.id}`,
  label: `${entity.name} monthly revenue, year on year`,
  // TSMC has a US listing we price; the rest are listed only in Taipei.
  entity: entity.us_ticker
    ? { kind: 'listed', id: entity.us_ticker }
    : { kind: 'supplier', id: entity.id },
  tickers: entity.leads,
  source: { kind: 'prints', series: 'tw_revenue', entity: entity.id },
  transform: 'change',
  frequency: 'monthly',
  test: 'lead_lag',
  aggregate: 'last',
  available_after_days: 10,
  // TSMC's 6-Ks reach back to 2015 and Accton's page to 2023-07; the others start at our first read.
  history_from:
    entity.id === 'tsmc' ? '2015-01-01' : entity.id === 'accton' ? '2023-07-01' : '2026-10-01',
})

/**
 * Korea's chip exports in one window, as the year-on-year change the release
 * states. Korea Customs Service posts the first 10 days on the 11th, the
 * first 20 on the 21st and the confirmed month about the 15th of the next, so
 * the 10- and 20-day counts lead the month. Each point is dated public on its
 * release's embargo day, or the day KCS posted it; available_after_days is
 * the fallback for neither. MU is the listed memory maker; Samsung and SK hynix
 * aren't in MARKET_SYMBOLS.
 */
const krChips = (window: PrintWindow, label: string, lag: number): SignalDef => ({
  id: window === 'month' ? 'kr-chip-exports' : `kr-chip-exports-${window}`,
  label,
  entity: { kind: 'supplier', id: 'kr-semiconductors' },
  tickers: PRINT_ENTITIES.find((e) => e.id === 'kr-semiconductors')!.leads,
  source: { kind: 'prints', series: 'kr_chip_exports', entity: 'kr-semiconductors', window },
  transform: 'change',
  frequency: 'monthly',
  test: 'lead_lag',
  aggregate: 'last',
  available_after_days: lag,
  // The 10- and 20-day releases state the chip figure from August 2021; the
  // confirmed month has it from the board's oldest release, August 2016.
  history_from: window === 'month' ? '2016-08-01' : '2021-08-01',
})

/** A company's new-issue repricing: a wider spread than its last deal, as an event (layers/credit). */
const creditReprice = (ticker: string, company: string): SignalDef => ({
  id: `credit-reprice-${ticker.toLowerCase()}`,
  label: `${company}’s new notes against its last deal, 5-year spread`,
  entity: { kind: 'listed', id: ticker },
  tickers: [ticker],
  source: { kind: 'credit_reprice', ticker },
  transform: 'change',
  frequency: 'event',
  test: 'event',
  signed: true,
  available_after_days: 0,
  history_from: '2018-01-01',
})

export const CREDIT_SIGNAL_COMPANIES: readonly (readonly [string, string])[] = [
  ['ORCL', 'Oracle'],
  ['META', 'Meta'],
  ['AMZN', 'Amazon'],
  ['AVGO', 'Broadcom'],
]

/** The term-sheet issuers we price: the stocks the pooled repricing series is measured on. */
const CREDIT_POOL = TERM_SHEET_TICKERS.filter((t) =>
  (MARKET_SYMBOLS as readonly string[]).includes(t),
)

/**
 * Every priced issuer's repricing events at once, each on its own stock. No
 * issuer has enough deals to test alone (docs/credit-rerating.md › The
 * signal). Two series: from the close before the term sheet's filing day,
 * and from the close of the session after it.
 */
const creditRepricePooled = (id: string, label: string, entry: EventEntry): SignalDef => ({
  id,
  label,
  entity: { kind: 'group', id: 'term-sheet-issuers' },
  tickers: CREDIT_POOL,
  source: { kind: 'credit_reprice_pooled', tickers: CREDIT_POOL, entry, benchmark: 'universe' },
  transform: 'change',
  frequency: 'event',
  test: 'event',
  signed: true,
  available_after_days: 0,
  history_from: '2018-01-01',
})

/**
 * A company's filed results against its call guidance: each filing that settles a figure
 * its management guided, the error against the midpoint, averaged when one filing settles
 * several. Retired 2026-12-01. The tickers are the 41 whose calls were read that day, so
 * a company added to the call reader later doesn't add a retired series.
 */
const GUIDANCE_SURPRISE_COMPANIES: readonly (readonly [string, string])[] = [
  ['MSFT', 'Microsoft'],
  ['AMZN', 'Amazon'],
  ['GOOGL', 'Alphabet'],
  ['META', 'Meta'],
  ['ORCL', 'Oracle'],
  ['AMD', 'AMD'],
  ['AVGO', 'Broadcom'],
  ['CBRS', 'Cerebras'],
  ['INTC', 'Intel'],
  ['MRVL', 'Marvell'],
  ['NVDA', 'Nvidia'],
  ['QCOM', 'Qualcomm'],
  ['ALAB', 'Astera Labs'],
  ['ANET', 'Arista'],
  ['CRDO', 'Credo'],
  ['AAOI', 'Applied Optoelectronics'],
  ['CIEN', 'Ciena'],
  ['COHR', 'Coherent'],
  ['FN', 'Fabrinet'],
  ['LITE', 'Lumentum'],
  ['DELL', 'Dell'],
  ['HPE', 'HPE'],
  ['SMCI', 'Supermicro'],
  ['AKAM', 'Akamai'],
  ['CRWV', 'CoreWeave'],
  ['IREN', 'IREN'],
  ['APLD', 'Applied Digital'],
  ['CIFR', 'Cipher Mining'],
  ['CORZ', 'Core Scientific'],
  ['GLXY', 'Galaxy'],
  ['HUT', 'Hut 8'],
  ['RIOT', 'Riot Platforms'],
  ['WULF', 'TeraWulf'],
  ['AEP', 'AEP'],
  ['BE', 'Bloom Energy'],
  ['DTE', 'DTE Energy'],
  ['ETR', 'Entergy'],
  ['GEV', 'GE Vernova'],
  ['PNW', 'Pinnacle West'],
  ['WEC', 'WEC Energy'],
  ['WMB', 'Williams'],
]

const guidanceSurprise = (ticker: string, company: string): SignalDef => ({
  id: `guidance-surprise-${ticker.toLowerCase()}`,
  label: `${company} filed results against its call guidance`,
  entity: { kind: 'listed', id: ticker },
  tickers: [ticker],
  source: { kind: 'guidance_surprise', ticker },
  transform: 'change',
  frequency: 'event',
  test: 'event',
  signed: true,
  available_after_days: 0,
  history_from: '2018-01-01',
  retired: {
    date: '2026-12-01',
    reason:
      'Dated each miss at the 10-Q or 10-K, after the earnings release had the number, and averaged revenue, capex and margin errors into one sign.',
    replaced_by: 'release-timed-surprise-revenue',
  },
})

/** A hyperscaler's filed capex against the capex it guided on its calls, on the suppliers it buys from. */
const capexSurprise = (ticker: string, company: string): SignalDef => ({
  ...guidanceSurprise(ticker, company),
  id: `guidance-capex-surprise-${ticker.toLowerCase()}`,
  label: `${company} filed capex against its call guidance`,
  tickers: ['NVDA', 'AVGO', 'AMD', 'ANET'],
  source: { kind: 'guidance_surprise', ticker, metric: 'capex' },
  retired: {
    date: '2026-12-03',
    reason:
      'Dated each miss at the 10-Q, after the earnings release had the number, with one to six events a company: years from a test.',
    replaced_by: 'capex-hyperscalers-yoy',
  },
})

/**
 * xAI's roles moved to SpaceX's Greenhouse board on 2026-12-03, filtered to SpaceX's own
 * xAI label, which also covers X. That is another population, so the series on xAI's own
 * board stop at its last read and are retired, and the new board's start afresh.
 */
const XAI_BOARD_MOVED: SignalRetirement = {
  date: '2026-12-09',
  reason:
    'xAI’s own board closed on 2026-12-03 and its roles moved to SpaceX’s board, under a label that also covers X. The series stops at the old board’s last read.',
}

const xaiOwnBoard: readonly SignalDef[] = [
  {
    ...hiring('xai', 'Open roles, xAI’s own board'),
    source: { kind: 'hiring', lab: 'xai', board: 'earlier' },
    retired: { ...XAI_BOARD_MOVED, replaced_by: 'hiring-open-roles-xai-spacex' },
  },
  {
    ...hiringMonthly('xai', 'Open roles by month, xAI’s own board, archived copies then live'),
    source: { kind: 'hiring', lab: 'xai', archived: true, board: 'earlier' },
    retired: { ...XAI_BOARD_MOVED, replaced_by: 'hiring-open-roles-xai-spacex-monthly' },
  },
]

const xaiSpacexBoard: readonly SignalDef[] = [
  {
    ...hiring('xai', 'Open roles, xAI on SpaceX’s board'),
    id: 'hiring-open-roles-xai-spacex',
    history_from: '2026-12-03',
  },
  {
    ...hiring('xai', 'Open roles by month, xAI on SpaceX’s board'),
    id: 'hiring-open-roles-xai-spacex-monthly',
    frequency: 'monthly',
    history_from: '2026-12-03',
  },
]

/** What a group entity is called on the page, by its id. */
export const SIGNAL_GROUPS: Readonly<Record<string, string>> = {
  'ramp-businesses': 'US businesses on Ramp',
  'guided-companies': 'Companies that guide revenue',
  'term-sheet-issuers': 'Companies that file term sheets',
}

/** A pooled source's measure, or null for a source tested ticker by ticker. */
export function pooledMeasure(source: SignalSource): PooledMeasure | null {
  return source.kind === 'release_surprise' ||
    source.kind === 'guidance_revision' ||
    source.kind === 'credit_reprice_pooled'
    ? source
    : null
}

export const isPooled = (def: Pick<SignalDef, 'source'>) => pooledMeasure(def.source) !== null

/** The tickers a series' cells are filed under: its own, or the pooled one. */
export const cellTickers = (def: Pick<SignalDef, 'source' | 'tickers'>): readonly string[] =>
  isPooled(def) ? [POOLED_TICKER] : def.tickers

/**
 * Revenue against guidance at the earnings release, over every company whose
 * calls are read. Two series on the same events: the return from the close
 * before the release, which holds the market's reaction, and the return from
 * the close after it, which is what the surprise leads.
 */
const releaseSurprise = (id: string, label: string, entry: EventEntry): SignalDef => ({
  id,
  label,
  entity: { kind: 'group', id: 'guided-companies' },
  tickers: GUIDANCE_SIGNAL_COMPANIES.map(([ticker]) => ticker),
  source: {
    kind: 'release_surprise',
    metric: 'revenue',
    tickers: GUIDANCE_SIGNAL_COMPANIES.map(([ticker]) => ticker),
    entry,
  },
  transform: 'change',
  frequency: 'event',
  test: 'event',
  signed: true,
  available_after_days: 0,
  history_from: '2018-01-01',
})

/**
 * The same two questions with each event on the session that first trades it
 * and each return less the other stocks we price: the reaction that session,
 * and what follows its close. For the surprise at the release, and for
 * revenue guidance raised or cut on the call.
 */
const timedRelease = (
  kind: 'release_surprise' | 'guidance_revision',
  id: string,
  label: string,
  entry: EventEntry,
): SignalDef => {
  const measure = {
    metric: 'revenue',
    tickers: GUIDANCE_SIGNAL_COMPANIES.map(([ticker]) => ticker),
    entry,
    benchmark: 'universe',
  } as const
  return {
    ...releaseSurprise(id, label, entry),
    source: kind === 'release_surprise' ? { kind, timed: true, ...measure } : { kind, ...measure },
  }
}

/** The companies whose calls are read, by ticker; the four foreign filers have no scorable quarters. */
const GUIDANCE_SIGNAL_COMPANIES: readonly [string, string][] = curatedCalls.companies
  .filter((c) => !FOREIGN_FILERS.has(c.ticker))
  .map((c) => [c.ticker, c.company])

/**
 * The stocks a host's data-center hiring should lead beyond its own: the GPU
 * maker it buys from, and the tenants and lessees its filings name
 * (suppliers.json). Hiring for a site comes before the megawatts, and the
 * megawatts before the revenue.
 */
const LISTED_HIRING_TICKERS: Readonly<Record<string, readonly string[]>> = {
  CRWV: ['NVDA'],
  NBIS: ['NVDA', 'MSFT'],
  GLXY: ['CRWV'],
  HUT: ['ANT'],
  CIFR: ['AMZN', 'GOOGL'],
  GOOGL: ['AVGO'],
}

/**
 * A listed company's open roles, as each week's last read. History starts
 * at our first read of the boards, so every series is thin for now.
 */
const listedHiring = (
  board: string,
  ticker: string,
  company: string,
  metric: 'total' | 'datacenter',
): SignalDef => ({
  id: `listed-hiring-${ticker.toLowerCase()}-${metric === 'total' ? 'open-roles' : 'datacenter-roles'}`,
  label: metric === 'total' ? `Open roles, ${company}` : `Data-center roles, ${company}`,
  entity: { kind: 'listed', id: ticker },
  tickers: metric === 'total' ? [ticker] : [ticker, ...(LISTED_HIRING_TICKERS[ticker] ?? [])],
  source: { kind: 'listed_hiring', board, metric },
  transform: 'level',
  frequency: 'weekly',
  test: 'lead_lag',
  aggregate: 'last',
  available_after_days: 1,
  history_from: '2026-11-21',
})

/** Every board's total, and a host's data-center roles: a chipmaker's "data center" roles sell to them. */
const LISTED_HIRING_SIGNALS: readonly SignalDef[] = LISTED_BOARDS.flatMap((b) => [
  ...(b.scope === 'all' ? [listedHiring(b.id, b.ticker, b.company, 'total')] : []),
  ...(b.host ? [listedHiring(b.id, b.ticker, b.company, 'datacenter')] : []),
])

export const SIGNALS: readonly SignalDef[] = [
  npm('npm-anthropic-sdk', 'anthropic', '@anthropic-ai/sdk npm downloads'),
  npm('npm-claude-code', 'anthropic', 'Claude Code npm downloads'),
  npm('npm-claude-agent-sdk', 'anthropic', 'Claude Agent SDK npm downloads'),
  npm('npm-openai', 'openai', 'openai npm downloads'),
  npm('npm-codex', 'openai', 'Codex CLI npm downloads'),
  npm('npm-openai-agents', 'openai', 'OpenAI Agents SDK npm downloads'),
  npm('npm-google-genai', 'google', '@google/genai npm downloads'),
  npm('npm-gemini-cli', 'google', 'Gemini CLI npm downloads'),
  npm('npm-mistral', 'mistral', 'Mistral npm downloads'),
  sdkShare(
    'npm-anthropic-sdk',
    'anthropic',
    'Anthropic share of lab SDK npm downloads',
    NPM_SHARE_FROM,
  ),
  sdkShare('npm-openai', 'openai', 'OpenAI share of lab SDK npm downloads', NPM_SHARE_FROM),
  sdkShare('npm-google-genai', 'google', 'Google share of lab SDK npm downloads', NPM_SHARE_FROM),
  sdkShare(
    'pypi-anthropic',
    'anthropic',
    'Anthropic share of lab SDK PyPI downloads',
    PYPI_SHARE_FROM,
  ),
  sdkShare('pypi-openai', 'openai', 'OpenAI share of lab SDK PyPI downloads', PYPI_SHARE_FROM),
  pypi('pypi-anthropic', 'anthropic', 'anthropic PyPI downloads'),
  pypi('pypi-claude-agent-sdk', 'anthropic', 'claude-agent-sdk PyPI downloads'),
  pypi('pypi-openai', 'openai', 'openai PyPI downloads'),
  pypi('pypi-openai-agents', 'openai', 'openai-agents PyPI downloads'),
  pypi('pypi-google-genai', 'google', 'google-genai PyPI downloads'),
  pypi('pypi-mistralai', 'mistral', 'mistralai PyPI downloads'),
  pypi('pypi-xai-sdk', 'xai', 'xai-sdk PyPI downloads'),
  ramp('anthropic', 'anthropic', 'Ramp AI Index, Anthropic adoption'),
  ramp('openai', 'openai', 'Ramp AI Index, OpenAI adoption'),
  ramp('xai', 'xai', 'Ramp AI Index, xAI adoption'),
  rampOverall,
  openrouter('anthropic', 'OpenRouter token share, Anthropic'),
  openrouter('openai', 'OpenRouter token share, OpenAI'),
  openrouter('google', 'OpenRouter token share, Google'),
  openrouter('xai', 'OpenRouter token share, xAI'),
  openrouter('deepseek', 'OpenRouter token share, DeepSeek'),
  probes('anthropic', 'Probe strain, Anthropic'),
  probes('openai', 'Probe strain, OpenAI'),
  probes('google', 'Probe strain, Google'),
  hiring('anthropic', 'Open roles, Anthropic'),
  hiring('openai', 'Open roles, OpenAI'),
  hiring('google', 'Open roles, Google DeepMind'),
  ...xaiOwnBoard.slice(0, 1),
  hiring('meta', 'Open roles, Meta'),
  hiringMonthly('anthropic', 'Open roles by month, Anthropic, archived copies then live'),
  hiringMonthly('openai', 'Open roles by month, OpenAI, archived copies then live'),
  hiringMonthly('google', 'Open roles by month, Google DeepMind, archived copies then live'),
  ...xaiOwnBoard.slice(1),
  ...xaiSpacexBoard,
  archivedIncidents('openai', 'Incidents a month, OpenAI, archived status feed', '2023-01-01'),
  archivedIncidents(
    'anthropic',
    'Incidents a month, Anthropic, archived status feed',
    '2023-03-01',
  ),
  launches('anthropic', 'Model launches, Anthropic', '2024-03-01'),
  launches('openai', 'Model launches, OpenAI', '2023-01-01'),
  launches('google', 'Model launches, Google', '2023-12-01'),
  launches('xai', 'Model launches, xAI', '2024-11-04'),
  launches('deepseek', 'Model launches, DeepSeek', '2024-05-01'),
  launches('mistral', 'Model launches, Mistral', '2023-12-01'),
  priceCuts('anthropic', 'Price cuts, Anthropic', '2024-03-01'),
  priceCuts('openai', 'Price cuts, OpenAI', '2023-01-01'),
  priceCuts('google', 'Price cuts, Google', '2023-12-01'),
  priceCuts('xai', 'Price cuts, xAI', '2024-11-04'),
  priceCuts('deepseek', 'Price cuts, DeepSeek', '2024-05-01'),
  filedQuarters(
    'msft-openai-other-income',
    'Microsoft’s quarterly gain or loss on OpenAI, as first filed',
    'openai',
    'MSFT',
    {
      kind: 'filed_quarters',
      ticker: 'MSFT',
      concept: 'us-gaap:NonoperatingIncomeExpense',
      member: 'msft:OpenAIGlobalLlcMember',
    },
    '2024-07-01',
  ),
  filedQuarters(
    'amzn-anthropic-upward-marks',
    'Amazon’s quarterly upward marks on Anthropic, as first filed',
    'anthropic',
    'AMZN',
    {
      kind: 'filed_quarters',
      ticker: 'AMZN',
      concept:
        'us-gaap:EquitySecuritiesWithoutReadilyDeterminableFairValueUpwardPriceAdjustmentAnnualAmount',
      member: 'amzn:AnthropicMember',
      text_metric: 'upward_adjustment',
    },
    '2025-07-01',
  ),
  {
    id: 'googl-api-tokens',
    label: 'Alphabet’s stated API tokens per minute, change on the quarter',
    entity: lab('google'),
    tickers: ['GOOGL'],
    source: {
      kind: 'quarterly_growth',
      recipe: 'sec-googl-api-tokens',
      key: 'api_tokens_per_minute',
      // Alphabet's releases have gone out 22 to 36 days after the quarter.
      lag_days: 36,
    },
    transform: 'change',
    frequency: 'monthly',
    test: 'lead_lag',
    aggregate: 'last',
    available_after_days: 0,
    history_from: '2025-07-01',
  },
  {
    id: 'limit-raises-anthropic',
    label: 'Rate limits and spend caps raised, Anthropic',
    entity: lab('anthropic'),
    tickers: tickersOf('anthropic'),
    source: { kind: 'limit_raises', recipe: 'limits-anthropic' },
    transform: 'level',
    frequency: 'event',
    test: 'event',
    available_after_days: 0,
    // The first copy of the page the Archive holds that reads.
    history_from: '2024-03-01',
  },
  gpu('gpu-h100-median', 'H100 median list price', 'H100', 'median'),
  gpu('gpu-b200-median', 'B200 median list price', 'B200', 'median'),
  gpu('gpu-h100-spot-share', 'H100 spot share', 'H100', 'spot_share'),
  lambdaH100,
  {
    id: 'revenue-vs-reported-anthropic',
    label: 'Anthropic filed revenue against press reports',
    entity: lab('anthropic'),
    tickers: tickersOf('anthropic'),
    source: { kind: 'revenue_vs_reported', lab: 'anthropic' },
    transform: 'change',
    frequency: 'event',
    test: 'event',
    signed: true,
    available_after_days: 0,
    history_from: '2026-10-26',
  },
  {
    id: 'revenue-vs-reported-openai',
    label: 'OpenAI filed revenue against press reports',
    entity: lab('openai'),
    tickers: tickersOf('openai'),
    source: { kind: 'revenue_vs_reported', lab: 'openai' },
    transform: 'change',
    frequency: 'event',
    test: 'event',
    signed: true,
    available_after_days: 0,
    history_from: '2026-10-26',
  },
  gridLoad('ERCO', 'ERCOT', 'month'),
  gridLoad('PJM', 'PJM', 'month'),
  gridLoad('MISO', 'MISO', 'month'),
  gridLoad('NYIS', 'NYISO', 'month'),
  gridLoad('AZPS', 'APS (Arizona)', 'month'),
  gridLoad('ERCO', 'ERCOT', 'week'),
  gridLoad('PJM', 'PJM', 'week'),
  gridLoad('MISO', 'MISO', 'week'),
  gridLoad('NYIS', 'NYISO', 'week'),
  gridLoad('AZPS', 'APS (Arizona)', 'week'),
  ercot('observed_peak_mw', 'ERCOT large load observed, sum of monthly peaks'),
  ercot('approved_to_energize_mw', 'ERCOT large load approved to energize'),
  ...PRINT_ENTITIES.filter((e) => e.series === 'tw_revenue').map(twRevenue),
  krChips('d10', 'Korea chip exports, first 10 days, year on year', 0),
  krChips('d20', 'Korea chip exports, first 20 days, year on year', 0),
  krChips('month', 'Korea chip exports, month, year on year', 20),
  krHs8542,
  releaseSurprise(
    'release-surprise-revenue',
    'Revenue against guidance, from the close before the earnings release',
    'before',
  ),
  releaseSurprise(
    'release-drift-revenue',
    'Revenue against guidance, from the close after the earnings release',
    'after',
  ),
  timedRelease(
    'release_surprise',
    'release-timed-surprise-revenue',
    'Revenue against guidance, the session the release first trades',
    'before',
  ),
  timedRelease(
    'release_surprise',
    'release-timed-drift-revenue',
    'Revenue against guidance, from the close of the session the release first trades',
    'on',
  ),
  timedRelease(
    'guidance_revision',
    'guidance-revision-revenue',
    'Revenue guidance raised or cut, the session the release first trades',
    'before',
  ),
  timedRelease(
    'guidance_revision',
    'guidance-revision-drift-revenue',
    'Revenue guidance raised or cut, from the close of the session the release first trades',
    'on',
  ),
  ...CREDIT_SIGNAL_COMPANIES.map(([ticker, company]) => creditReprice(ticker, company)),
  creditRepricePooled(
    'credit-reprice-pooled',
    'New notes against the issuer’s last deal, 5-year spread, from the close before the term sheet',
    'before',
  ),
  creditRepricePooled(
    'credit-reprice-drift-pooled',
    'New notes against the issuer’s last deal, 5-year spread, from the close after the term sheet',
    'after',
  ),
  ...LISTED_HIRING_SIGNALS,
  ...FILED_GROWTH_SIGNALS,
  ...GUIDANCE_SURPRISE_COMPANIES.map(([ticker, company]) => guidanceSurprise(ticker, company)),
  // Amazon guides net capex, which isn't scored (calls/actuals.ts).
  capexSurprise('MSFT', 'Microsoft'),
  capexSurprise('GOOGL', 'Alphabet'),
  capexSurprise('META', 'Meta'),
  capexSurprise('ORCL', 'Oracle'),
]

const ENTRY_WORDS: Record<EventEntry, string> = {
  before: 'from the close before it',
  after: 'from the close of the session after it',
  on: 'from that session’s close',
}

/** How a pooled source dates and measures its events, for its source label. */
const pooledLabel = (source: PooledMeasure, timed: boolean) =>
  `${timed ? 'dated the session that first trades the earnings 8-K (call_documents.accepted_at)' : 'dated the earnings 8-K (call_documents)'}, ${ENTRY_WORDS[source.entry]}, ${source.benchmark === 'universe' ? 'less the other stocks we price, ' : ''}pooled by calendar quarter`

/** Where a series is read from, in the names /data and the exports use. */
export function sourceLabel(source: SignalSource): string {
  switch (source.kind) {
    case 'recipe':
      return `recipe_observations: ${source.recipe}${source.key ? ` (${source.key})` : ''}${source.first_published ? ', each month as its first release put it' : ''}`
    case 'download_series':
      return `download_series: ${source.id}`
    case 'probe_days':
      return `probe_days: ${source.lab}`
    case 'openrouter_share':
      return 'rankings: OpenRouter weekly tokens'
    case 'gpu':
      return `gpu-prices history: ${source.gpu} ${source.metric === 'median' ? 'median' : 'spot share'}`
    case 'hiring': {
      const board = source.board === 'earlier' ? ' on the board it moved off' : ''
      return source.archived
        ? `archived_hiring: ${source.lab} open roles on archived copies of its board, then jobs: ${source.lab} open roles${board}`
        : `jobs: ${source.lab} open roles${board}`
    }
    case 'archived_incidents':
      return `archived_incidents: ${source.lab} incidents started each month, months the copies reach in full`
    case 'archived_gpu':
      return `archived_gpu_prices: ${source.provider} ${source.gpu}, USD per GPU-hour on archived copies of its price page`
    case 'launches':
      return 'archived_prices: first listing, to 2026-08-25; then alerts: model-floor'
    case 'price_changes':
      return 'archived_prices: input price between copies, to 2026-08-25; then changes: model input price'
    case 'revenue_vs_reported':
      return 'ground truth: filed revenue against reported'
    case 'grid_load':
      return `grid_load_days: ${source.ba}, ${source.period === 'month' ? 'monthly' : 'weekly'} against a year before, as EIA’s files read now (it revises past days)`
    case 'ercot_large_loads':
      return `ercot_large_load_facts: ${source.metric}, first stated`
    case 'prints':
      return `hardware_prints: ${source.series} ${source.entity}${source.window && source.window !== 'month' ? ` ${source.window}` : ''}, ${source.yoy === 'derived' ? 'year-on-year change computed from the values as public' : 'stated year-on-year change'}, first release`
    case 'guidance_surprise':
      return `guidance_resolutions: ${source.ticker}${source.metric ? ` ${source.metric}` : ''}, error against the guided midpoint`
    case 'release_surprise':
      return `guidance_resolutions: ${source.metric} against the guided midpoint less the company’s usual error, ${pooledLabel(source, source.timed ?? false)}`
    case 'guidance_revision':
      return `filed_guidance: ${source.metric} midpoint against the one guided for the same period on the call before, ${pooledLabel(source, true)}`
    case 'listed_hiring':
      return `listed_hiring_reads: ${source.board}, ${source.metric === 'total' ? 'open roles' : 'data-center roles'}`
    case 'filed_quarters':
      return `filed_facts: ${source.ticker} ${source.concept} on ${source.member}${source.text_metric ? `, before that filed_text_facts: ${source.text_metric}` : ''}, 3 months, first filed`
    case 'credit_reprice_pooled':
      return `debt_offerings: term sheets of ${source.tickers.join(', ')}, 5-year spread less the issuer’s last deal’s, dated the filing day, ${ENTRY_WORDS[source.entry]}, ${source.benchmark === 'universe' ? 'less the other stocks we price, ' : ''}pooled by calendar quarter`
    case 'credit_reprice':
      return `debt_offerings: ${source.ticker} term sheets, 5-year spread less the last deal’s, dated the filing day`
    case 'limit_raises':
      return `archived_rate_limits, then recipe_observations: ${source.recipe}, each limit raised`
    case 'quarterly_growth':
      return `recipe_observations: ${source.recipe} (${source.key}), log change on the quarter, public on its release`
    case 'filed_growth':
      return `filed_facts: ${source.filers.map((f) => `${f.ticker} ${f.concept}`).join(', ')}, total, ${source.measure === 'flow' ? '3 months' : 'at quarter end'}, first filed, log change on the ${source.versus}${source.filers.length > 1 ? ', summed like for like' : ''}`
  }
}

/** A page of the site that shows the data a series reads, by its title. */
export interface SignalPage {
  path: string
  title: string
}

const PAGES = {
  demand: { path: '/rankings', title: 'Demand' },
  incidents: { path: '/incidents', title: 'Incidents' },
  gpu: { path: '/compute', title: 'GPU prices' },
  hiring: { path: '/hiring', title: 'Hiring' },
  prices: { path: '/prices', title: 'API prices' },
  claims: { path: '/ground-truth', title: 'Claims vs filings' },
  power: { path: '/power', title: 'Power' },
  hardware: { path: '/hardware', title: 'Chips & servers' },
  hyperscalers: { path: '/exposure', title: 'Hyperscalers' },
  credit: { path: '/credit', title: 'Credit' },
} as const satisfies Record<string, SignalPage>

/** The recipes a series reads that a page shows. */
const RECIPE_PAGES: Record<string, SignalPage> = {
  'ramp-ai-index': PAGES.demand,
  'sec-googl-api-tokens': PAGES.demand,
  'limits-anthropic': PAGES.incidents,
}

/** The filers whose capex and remaining performance obligations /exposure charts. */
const EXPOSURE_FILERS = new Set(['MSFT', 'GOOGL', 'AMZN', 'META', 'ORCL'])

/** The page that shows the data a series reads, or null when no page shows it. */
export function sourcePage(source: SignalSource): SignalPage | null {
  switch (source.kind) {
    case 'recipe':
    case 'quarterly_growth':
    case 'limit_raises':
      return RECIPE_PAGES[source.recipe] ?? null
    case 'download_series':
    case 'openrouter_share':
      return PAGES.demand
    case 'probe_days':
    case 'archived_incidents':
      return PAGES.incidents
    case 'gpu':
    case 'archived_gpu':
      return PAGES.gpu
    case 'hiring':
    case 'listed_hiring':
      return PAGES.hiring
    case 'launches':
    case 'price_changes':
      return PAGES.prices
    case 'revenue_vs_reported':
    case 'guidance_surprise':
    case 'release_surprise':
    case 'guidance_revision':
      return PAGES.claims
    case 'grid_load':
    case 'ercot_large_loads':
      return PAGES.power
    case 'prints':
      return PAGES.hardware
    case 'filed_quarters':
      return PAGES.hyperscalers
    case 'filed_growth':
      return source.filers.every((f) => EXPOSURE_FILERS.has(f.ticker)) ? PAGES.hyperscalers : null
    case 'credit_reprice':
    case 'credit_reprice_pooled':
      return PAGES.credit
  }
}
