// The statistics: pure functions of a series and a price panel, so tests drive them with
// made-up numbers.
//
// Lead-lag. A series is folded into its period (week or month) and turned into one change
// a period (log change for a level or a normalized level, a difference for a share, as
// given for a change). Each change is dated at the first session after it became public
// (registry › available_after_days). Its forward return over h sessions is the ticker's
// return less the benchmark's; the statistic is the Pearson correlation of the two.
//
// Event study. Each event day's abnormal return runs from the close of the last session
// before the event to h sessions later (h = 1 is the event day's own move). The statistic
// is the mean, signed by the event's value where the registry says so. An event dated only
// to the gap between two copies of a page counts at a horizon only when the gap is narrow
// enough (maxWindowDays).
//
// Both hold out the newest third of observations by date, so the out-of-sample number is
// one nobody could have fitted. A series a wave registered splits where the newest third
// began on the wave's registration day, and everything after is held out too, so the cut
// never moves after the wave is committed (holdoutFrom › frozen). Returns over h sessions from observations fewer than h
// sessions apart overlap, so each p-value's sample is shrunk (overlapInflation), where n
// counts the sessions entered: observations made public on one day share one return. The
// shrink is the whole overlap, about n × spacing / h, for a plain mean. For a correlation
// or a signed mean it is only as much of the overlap as the signal's changes or the
// events' signs repeat from one observation to the next. Shrinking those by the whole
// overlap gives a test that rejects nothing (signals-calibration.test.ts holds every
// statistic to the nominal rate over noise).
//
// An observation older than the ticker's first close is left out of both the test and
// the hold-out split: the panel can't say which session followed it, and a search would
// hand every such observation the first session's return. The split is each ticker's own,
// so a stock listed late keeps an in-sample half instead of landing whole in the hold-out.
//
// Pooled event study. One series of events from many companies, each measured on its own
// stock. Events are averaged within their calendar quarter first and the statistic is the
// mean of the quarter means: companies report in the same weeks and their returns move
// together, so one earnings season counts once. The hold-out is the newest third of quarters.
//
// Benchmark. A return is less SPY's, or with UNIVERSE less the equal-weight average of every
// other stock in the panel over the same sessions. Nearly every ticker here is a chip,
// hardware, cloud or power name that moves with the rest, so the second takes out the move
// they share and leaves less noise.

import { addDays, BENCHMARKS, type PricePanel } from './market'

export interface Point {
  date: string
  value: number
  /**
   * The day the value became public, where the source states it (a release
   * time). Without it the change is public available_after_days after its
   * period ends. A 10-day count is public before its month ends.
   */
  available?: string
}

export type Period = 'day' | 'week' | 'month'

// ── periods ─────────────────────────────────────────────────────────────────

const ms = (date: string) => Date.parse(`${date}T00:00:00Z`)

/** The period a date falls in, named by its first day (a week starts Monday). */
export function periodKey(date: string, period: Period): string {
  if (period === 'day') return date
  if (period === 'month') return `${date.slice(0, 7)}-01`
  const dow = new Date(ms(date)).getUTCDay()
  return addDays(date, -((dow + 6) % 7))
}

function nextPeriod(key: string, period: Period): string {
  if (period === 'day') return addDays(key, 1)
  if (period === 'week') return addDays(key, 7)
  const [y, m] = key.split('-').map(Number) as [number, number]
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`
}

export const periodEnd = (key: string, period: Period) =>
  period === 'day' ? key : addDays(nextPeriod(key, period), -1)

const daysIn = (key: string, period: Period) =>
  Math.round((ms(nextPeriod(key, period)) - ms(key)) / 86_400_000)

/**
 * Daily points folded into periods. `sum` keeps only periods with every day
 * present, since a partial week of downloads reads as a drop. `mean` needs
 * over half the period's days. `last` keeps the period's newest value.
 */
export function resample(
  points: readonly Point[],
  period: Period,
  aggregate: 'sum' | 'mean' | 'last',
): Point[] {
  const groups = new Map<string, Point[]>()
  for (const p of points) {
    const key = periodKey(p.date, period)
    const list = groups.get(key) ?? []
    list.push(p)
    groups.set(key, list)
  }
  const out: Point[] = []
  for (const [key, list] of groups) {
    const days = new Set(list.map((p) => p.date)).size
    const total = list.reduce((s, p) => s + p.value, 0)
    if (aggregate === 'sum') {
      if (days >= daysIn(key, period)) out.push({ date: key, value: total })
    } else if (aggregate === 'mean') {
      if (days * 2 > daysIn(key, period)) out.push({ date: key, value: total / list.length })
    } else {
      const newest = list.reduce((a, b) => (b.date > a.date ? b : a))
      out.push(
        newest.available
          ? { date: key, value: newest.value, available: newest.available }
          : { date: key, value: newest.value },
      )
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1))
}

export interface Change {
  /** The period the change ends in. */
  period: string
  /** The day it became public. */
  available: string
  x: number
}

/** One change per pair of consecutive periods; a gap breaks the chain. */
export function changesOf(
  points: readonly Point[],
  transform: SignalTransform,
  period: Period,
  lagDays: number,
): Change[] {
  const out: Change[] = []
  for (let i = 0; i < points.length; i++) {
    const cur = points[i]!
    let x: number | null = null
    if (transform === 'change') {
      x = cur.value
    } else {
      const prev = points[i - 1]
      if (!prev || nextPeriod(prev.date, period) !== cur.date) continue
      if (transform === 'share') x = cur.value - prev.value
      else if (prev.value > 0 && cur.value > 0) x = Math.log(cur.value / prev.value)
    }
    if (x === null || !Number.isFinite(x)) continue
    out.push({
      period: cur.date,
      available: cur.available ?? addDays(periodEnd(cur.date, period), lagDays),
      x,
    })
  }
  return out
}

// ── returns ─────────────────────────────────────────────────────────────────

/** Index of the first session strictly after `date`. */
export function sessionAfter(dates: readonly string[], date: string): number {
  let lo = 0
  let hi = dates.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (dates[mid]! <= date) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** Index of the last session strictly before `date`, or -1. */
export function sessionBefore(dates: readonly string[], date: string): number {
  let lo = 0
  let hi = dates.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (dates[mid]! < date) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}

/** As a benchmark: the equal-weight average of every other stock in the panel. */
export const UNIVERSE = 'UNIVERSE'

/** Fewest other stocks with both closes for their average to stand as a benchmark. */
const MIN_UNIVERSE = 5

const INDEX_FUNDS = new Set<string>(BENCHMARKS)

/** The mean gross return from session i to i + h of every stock but `ticker` and the index funds. */
function universeReturn(panel: PricePanel, ticker: string, i: number, h: number): number | null {
  let sum = 0
  let n = 0
  for (const [symbol, closes] of panel.close) {
    if (symbol === ticker || INDEX_FUNDS.has(symbol)) continue
    const c0 = closes[i]
    const c1 = closes[i + h]
    if (!c0 || !c1) continue
    sum += c1 / c0
    n++
  }
  return n >= MIN_UNIVERSE ? sum / n : null
}

/** The ticker's return from session i to i + h, less the benchmark's. Null where a close is missing. */
export function abnormalReturn(
  panel: PricePanel,
  ticker: string,
  benchmark: string,
  i: number,
  h: number,
): number | null {
  const p = panel.close.get(ticker)
  if (!p || i < 0 || i + h >= panel.dates.length) return null
  const p0 = p[i]
  const p1 = p[i + h]
  if (!p0 || !p1) return null
  if (benchmark === UNIVERSE) {
    const u = universeReturn(panel, ticker, i, h)
    return u === null ? null : p1 / p0 - u
  }
  const b = panel.close.get(benchmark)
  const b0 = b?.[i]
  const b1 = b?.[i + h]
  if (!b0 || !b1) return null
  return p1 / p0 - b1 / b0
}

// ── statistics ──────────────────────────────────────────────────────────────

export function pearson(xs: readonly number[], ys: readonly number[]): number | null {
  const n = xs.length
  if (n < 3 || ys.length !== n) return null
  const mx = xs.reduce((s, v) => s + v, 0) / n
  const my = ys.reduce((s, v) => s + v, 0) / n
  let sxy = 0
  let sxx = 0
  let syy = 0
  for (let i = 0; i < n; i++) {
    const dx = xs[i]! - mx
    const dy = ys[i]! - my
    sxy += dx * dy
    sxx += dx * dx
    syy += dy * dy
  }
  if (sxx === 0 || syy === 0) return null
  // One value repeated can leave a rounding residue in its own mean, which reads as a
  // correlation of 1e-17 instead of none.
  if (xs.every((v) => v === xs[0]) || ys.every((v) => v === ys[0])) return null
  return sxy / Math.sqrt(sxx * syy)
}

function lnGamma(x: number): number {
  const c = [
    76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155,
    0.1208650973866179e-2, -0.5395239384953e-5,
  ]
  let y = x
  const t = x + 5.5 - (x + 0.5) * Math.log(x + 5.5)
  let s = 1.000000000190015
  for (const ci of c) s += ci / ++y
  return -t + Math.log((2.5066282746310005 * s) / x)
}

function betaContinuedFraction(a: number, b: number, x: number): number {
  const tiny = 1e-30
  let c = 1
  let d = 1 - ((a + b) * x) / (a + 1)
  if (Math.abs(d) < tiny) d = tiny
  d = 1 / d
  let h = d
  for (let m = 1; m <= 200; m++) {
    const m2 = 2 * m
    let aa = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2))
    d = 1 + aa * d
    if (Math.abs(d) < tiny) d = tiny
    c = 1 + aa / c
    if (Math.abs(c) < tiny) c = tiny
    d = 1 / d
    h *= d * c
    aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1))
    d = 1 + aa * d
    if (Math.abs(d) < tiny) d = tiny
    c = 1 + aa / c
    if (Math.abs(c) < tiny) c = tiny
    d = 1 / d
    const delta = d * c
    h *= delta
    if (Math.abs(delta - 1) < 3e-12) break
  }
  return h
}

/** The regularized incomplete beta function I_x(a, b). */
function incompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0
  if (x >= 1) return 1
  const front = Math.exp(
    lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x),
  )
  return x < (a + 1) / (a + b + 2)
    ? (front * betaContinuedFraction(a, b, x)) / a
    : 1 - (front * betaContinuedFraction(b, a, 1 - x)) / b
}

/** Two-sided p-value of a t statistic with `df` degrees of freedom. */
export function twoSidedP(t: number, df: number): number | null {
  if (!Number.isFinite(t) || df <= 0) return null
  return incompleteBeta(df / (df + t * t), df / 2, 0.5)
}

/** The sample left once returns over h sessions overlap: n × spacing / h, never above n. */
/** Median sessions between consecutive entries. */
function spacingOf(entries: readonly number[]): number {
  const gaps: number[] = []
  for (let i = 1; i < entries.length; i++) gaps.push(entries[i]! - entries[i - 1]!)
  return gaps.length ? middle(gaps) : 0
}

/**
 * Overlap by lag, on an even spacing: 1 + 2 Σ ρy(k) ρw(k) over the lags k whose
 * returns overlap. ρy(k) = 1 − k × spacing / h is the share of an h-session
 * return that the one k observations later repeats. ρw(k) is how far the weights
 * repeat at that lag (Σ w[i] w[i+k] / Σ w[i]²), floored at zero lag by lag.
 */
function laggedInflation(weights: readonly number[], spacing: number, h: number): number {
  const step = Math.max(spacing, 1) / h
  const power = weights.reduce((s, w) => s + w * w, 0)
  if (step >= 1 || power === 0) return 1
  let inflation = 1
  for (let k = 1; k * step < 1 && k < weights.length; k++) {
    let cross = 0
    for (let i = 0; i + k < weights.length; i++) cross += weights[i]! * weights[i + k]!
    inflation += 2 * (1 - k * step) * Math.max(0, cross / power)
  }
  return inflation
}

/**
 * Overlap pair by pair, on the gaps as they are: 1 + 2 Σ ρy(i, j) w[i] w[j] / Σ w[i]²
 * over the pairs fewer than h sessions apart, where ρy = 1 − gap / h. Never under 1.
 */
function pairwiseInflation(
  sessions: readonly number[],
  weights: readonly number[],
  h: number,
): number {
  const power = weights.reduce((s, w) => s + w * w, 0)
  if (power === 0) return 1
  let cross = 0
  for (let i = 0; i < sessions.length; i++) {
    for (let j = i + 1; j < sessions.length; j++) {
      const gap = sessions[j]! - sessions[i]!
      if (gap >= h) break
      cross += (1 - gap / h) * weights[i]! * weights[j]!
    }
  }
  return Math.max(1, 1 + (2 * cross) / power)
}

/**
 * How far overlapping returns inflate a statistic's variance. `sessions` are the
 * entries, ascending and distinct. `weights` are what each return is multiplied
 * by: a signal's changes less their mean for a correlation, each event's sign
 * for a signed mean, all ones for a plain mean.
 *
 * Overlap costs sample only as far as the weights repeat too. With weights of
 * one, returns h sessions long entered every s sessions lose the whole overlap
 * (h / s). With weights that say nothing about the next one, each stretch of
 * return is met once and nothing is lost. Two estimates, and the larger is
 * used: one by lag on the median spacing, one pair by pair on the gaps as they
 * are. Over noise (signals-calibration.test.ts) each alone lets a little too
 * much through somewhere: the first on unevenly spaced events, the second on
 * long horizons in a small sample.
 */
export function overlapInflation(
  sessions: readonly number[],
  weights: readonly number[],
  h: number,
): number {
  return Math.max(
    laggedInflation(weights, spacingOf(sessions), h),
    pairwiseInflation(sessions, weights, h),
  )
}

/**
 * The independent returns behind a set of entries, each with the weight its
 * return carries in the statistic. Observations entered on the same session
 * share one return (a year of monthly figures published in one release), so
 * they count once, with their mean weight, before overlap is taken out.
 */
function independentReturns(rows: readonly { entry: number; weight: number }[], h: number): number {
  const by = new Map<number, number[]>()
  for (const r of rows) by.set(r.entry, [...(by.get(r.entry) ?? []), r.weight])
  const sessions = [...by.keys()].sort((a, b) => a - b)
  const weights = sessions.map((s) => {
    const w = by.get(s)!
    return w.reduce((a, b) => a + b, 0) / w.length
  })
  return Math.floor(sessions.length / overlapInflation(sessions, weights, h))
}

/** Fewest independent returns a test runs on, once overlap is taken out. */
const MIN_EFFECTIVE = 3

const thin = (n: number): SignalStat => ({
  status: 'thin',
  n,
  estimate: null,
  t_stat: null,
  p_value: null,
})

function correlationStat(
  pairs: readonly { entry: number; x: number; y: number }[],
  h: number,
  min: number,
): SignalStat {
  const n = pairs.length
  if (n < min) return thin(n)
  const r = pearson(
    pairs.map((p) => p.x),
    pairs.map((p) => p.y),
  )
  if (r === null) return thin(n)
  const mean = pairs.reduce((s, p) => s + p.x, 0) / n
  const nEff = independentReturns(
    pairs.map((p) => ({ entry: p.entry, weight: p.x - mean })),
    h,
  )
  const df = nEff - 2
  if (nEff < MIN_EFFECTIVE || Math.abs(r) >= 1) return thin(n)
  const t = r * Math.sqrt(df / (1 - r * r))
  return {
    status: 'ok',
    n,
    estimate: r,
    t_stat: t,
    p_value: twoSidedP(t, df),
  }
}

/** `sign` is ±1 where the series is signed and absent where it isn't: the weight each return carries. */
function meanStat(
  rows: readonly { entry: number; car: number; sign?: number }[],
  h: number,
  min: number,
): SignalStat {
  const n = rows.length
  if (n < min) return thin(n)
  const mean = rows.reduce((s, r) => s + r.car, 0) / n
  const variance = rows.reduce((s, r) => s + (r.car - mean) ** 2, 0) / (n - 1)
  const nEff = independentReturns(
    rows.map((r) => ({ entry: r.entry, weight: r.sign ?? 1 })),
    h,
  )
  if (nEff < MIN_EFFECTIVE || variance <= 0) return thin(n)
  const t = mean / Math.sqrt(variance / nEff)
  return {
    status: 'ok',
    n,
    estimate: mean,
    t_stat: t,
    p_value: twoSidedP(t, nEff - 1),
  }
}

/**
 * The first held-out date. Without `frozen`, the newest third, so the cut moves forward as
 * figures arrive. With `frozen` (the day a wave registered the series), the in-sample part
 * is the older two-thirds of the dates known that day, or the first `minIn` dates where
 * that is more (a series registered before it had history), and every later date is held
 * out: once set, the cut never moves. Null while nothing would be held out.
 */
export function holdoutFrom(dates: readonly string[], frozen?: string, minIn = 0): string | null {
  if (!dates.length) return null
  const sorted = [...dates].sort()
  if (frozen === undefined) {
    return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * (1 - HOLDOUT_FRACTION)))]!
  }
  const known = sorted.filter((d) => d <= frozen).length
  return sorted[Math.max(Math.floor(known * (1 - HOLDOUT_FRACTION)), minIn)] ?? null
}

export interface CellResult {
  ticker: string
  horizon: SignalHorizon
  in: SignalStat & { from: string | null; to: string | null }
  out: SignalStat & { from: string | null; to: string | null }
}

const span = (dates: string[]) => ({
  from: dates.length ? dates.reduce((a, b) => (a < b ? a : b)) : null,
  to: dates.length ? dates.reduce((a, b) => (a > b ? a : b)) : null,
})

/** Index of the ticker's first session with a close, or -1 when it has none. */
function firstClose(panel: PricePanel, ticker: string): number {
  return panel.close.get(ticker)?.findIndex((c) => c !== null) ?? -1
}

export function leadLag(
  changes: readonly Change[],
  panel: PricePanel,
  tickers: readonly string[],
  benchmark: string,
  frozen?: string,
): CellResult[] {
  const cells: CellResult[] = []
  for (const ticker of tickers) {
    const first = firstClose(panel, ticker)
    const dated =
      first < 0
        ? []
        : changes
            .map((c) => ({ ...c, entry: sessionAfter(panel.dates, c.available) }))
            .filter((c) => c.available >= panel.dates[0]! && c.entry >= first)
    const cut = holdoutFrom(
      dated.map((c) => c.available),
      frozen,
      MIN_SAMPLE.lead_lag.in,
    )
    for (const h of SIGNAL_HORIZONS) {
      const rows = {
        in: [] as { entry: number; x: number; y: number; date: string }[],
        out: [] as { entry: number; x: number; y: number; date: string }[],
      }
      for (const c of dated) {
        const y = abnormalReturn(panel, ticker, benchmark, c.entry, h)
        if (y === null) continue
        rows[cut !== null && c.available >= cut ? 'out' : 'in'].push({
          entry: c.entry,
          x: c.x,
          y,
          date: c.available,
        })
      }
      cells.push({
        ticker,
        horizon: h,
        in: {
          ...correlationStat(rows.in, h, MIN_SAMPLE.lead_lag.in),
          ...span(rows.in.map((r) => r.date)),
        },
        out: {
          ...correlationStat(rows.out, h, MIN_SAMPLE.lead_lag.out),
          ...span(rows.out.map((r) => r.date)),
        },
      })
    }
  }
  return cells
}

export interface EventPoint {
  date: string
  /** Signs the abnormal return when the series is signed. */
  value: number
  /**
   * Days the event's date could be off by: an event known only to fall
   * between two copies of a page is dated at the first and keeps the gap.
   * Absent or 0 for a dated event.
   */
  window_days?: number
}

/**
 * The widest date window an event may carry at a horizon of h sessions.
 * Below 20 sessions the date must be known to within two days; from 20 on,
 * the window may span up to half the horizon's calendar days, so the return
 * from the close before the window still covers the event.
 */
export function maxWindowDays(h: number): number {
  return h < 20 ? 2 : Math.floor((h * 7) / 10)
}

/** One event a day: same-day events are one market reaction. Values add; the narrowest window holds. */
export function eventDays(events: readonly EventPoint[]): EventPoint[] {
  const by = new Map<string, EventPoint>()
  for (const e of events) {
    const prev = by.get(e.date)
    const window = Math.min(prev?.window_days ?? Infinity, e.window_days ?? 0)
    by.set(e.date, {
      date: e.date,
      value: (prev?.value ?? 0) + e.value,
      ...(window > 0 ? { window_days: window } : {}),
    })
  }
  return [...by.values()].sort((a, b) => (a.date < b.date ? -1 : 1))
}

export function eventStudy(
  events: readonly EventPoint[],
  panel: PricePanel,
  tickers: readonly string[],
  benchmark: string,
  signed: boolean,
  frozen?: string,
): CellResult[] {
  const all = eventDays(events)
  const cells: CellResult[] = []
  for (const ticker of tickers) {
    // An event needs a close before it, so the ticker's first session is too early as well.
    const first = firstClose(panel, ticker)
    const days =
      first < 0
        ? []
        : all
            .map((e) => ({ ...e, base: sessionBefore(panel.dates, e.date) }))
            .filter((e) => e.base >= first)
    const cut = holdoutFrom(
      days.map((e) => e.date),
      frozen,
      MIN_SAMPLE.event.in,
    )
    for (const h of SIGNAL_HORIZONS) {
      const rows = {
        in: [] as { entry: number; car: number; sign?: number; date: string }[],
        out: [] as { entry: number; car: number; sign?: number; date: string }[],
      }
      for (const e of days) {
        if (signed && e.value === 0) continue
        if ((e.window_days ?? 0) > maxWindowDays(h)) continue
        const ar = abnormalReturn(panel, ticker, benchmark, e.base, h)
        if (ar === null) continue
        rows[cut !== null && e.date >= cut ? 'out' : 'in'].push({
          entry: e.base,
          car: signed ? Math.sign(e.value) * ar : ar,
          ...(signed ? { sign: Math.sign(e.value) } : {}),
          date: e.date,
        })
      }
      cells.push({
        ticker,
        horizon: h,
        in: { ...meanStat(rows.in, h, MIN_SAMPLE.event.in), ...span(rows.in.map((r) => r.date)) },
        out: {
          ...meanStat(rows.out, h, MIN_SAMPLE.event.out),
          ...span(rows.out.map((r) => r.date)),
        },
      })
    }
  }
  return cells
}

// ── pooled events ───────────────────────────────────────────────────────────

/** An event measured on its own company's stock. */
export interface TickerEvent {
  date: string
  ticker: string
  /** Signs the abnormal return. */
  value: number
}

/**
 * before: from the close of the last session before the event's date, so the
 * return holds the market's own reaction. after: from the close of the first
 * session after it, by when a release on that date has traded for a session
 * whether it came before the open or after the close. on: from the close of
 * the first session on or after it, for an event dated to the session that
 * first trades it.
 */
export type EventEntry = 'before' | 'after' | 'on'

const ENTRY: Record<EventEntry, (dates: readonly string[], date: string) => number> = {
  before: sessionBefore,
  after: sessionAfter,
  on: (dates, date) => sessionBefore(dates, date) + 1,
}

/** The calendar quarter a date falls in, e.g. 2026Q4. */
export const quarterOf = (date: string) =>
  `${date.slice(0, 4)}Q${Math.ceil(Number(date.slice(5, 7)) / 3)}`

/** The mean of quarter means, tested across quarters. n counts the events behind them. */
function quarterStat(rows: readonly { quarter: string; car: number }[], min: number): SignalStat {
  const by = new Map<string, number[]>()
  for (const r of rows) by.set(r.quarter, [...(by.get(r.quarter) ?? []), r.car])
  const means = [...by.values()].map((v) => v.reduce((s, x) => s + x, 0) / v.length)
  const n = rows.length
  const q = means.length
  if (q < min) return thin(n)
  const mean = means.reduce((s, m) => s + m, 0) / q
  const variance = means.reduce((s, m) => s + (m - mean) ** 2, 0) / (q - 1)
  if (variance <= 0) return thin(n)
  const t = mean / Math.sqrt(variance / q)
  return { status: 'ok', n, estimate: mean, t_stat: t, p_value: twoSidedP(t, q - 1) }
}

/**
 * One cell a horizon, under POOLED_TICKER: every event's signed abnormal
 * return on its own ticker, averaged by calendar quarter. A sample needs
 * MIN_SAMPLE.pooled quarters, each with an event.
 */
/** Each event's return on its own stock, unsigned, with the quarter and the half it falls in. */
function pooledRows(
  events: readonly TickerEvent[],
  panel: PricePanel,
  benchmark: string,
  entry: EventEntry,
  h: SignalHorizon,
  frozen?: string,
) {
  const scored = events.flatMap((e, event) => {
    const base = ENTRY[entry](panel.dates, e.date)
    // Past the panel's last session the entry close doesn't exist yet.
    if (e.value === 0 || base < 0 || base >= panel.dates.length) return []
    const ar = abnormalReturn(panel, e.ticker, benchmark, base, h)
    if (ar === null) return []
    return [
      { event, quarter: quarterOf(panel.dates[base]!), ar, sign: Math.sign(e.value), date: e.date },
    ]
  })
  const cut = holdoutFrom(
    [...new Set(scored.map((r) => r.quarter))],
    frozen === undefined ? undefined : quarterOf(frozen),
    MIN_SAMPLE.pooled.in,
  )
  const rows = { in: [] as typeof scored, out: [] as typeof scored }
  for (const r of scored) rows[cut !== null && r.quarter >= cut ? 'out' : 'in'].push(r)
  return rows
}

export function pooledEventStudy(
  events: readonly TickerEvent[],
  panel: PricePanel,
  benchmark: string,
  entry: EventEntry,
  frozen?: string,
): CellResult[] {
  return SIGNAL_HORIZONS.map((h) => {
    const rows = pooledRows(events, panel, benchmark, entry, h, frozen)
    const stat = (sample: typeof rows.in, min: number) => ({
      ...quarterStat(
        sample.map((r) => ({ quarter: r.quarter, car: r.sign * r.ar })),
        min,
      ),
      ...span(sample.map((r) => r.date)),
    })
    return {
      ticker: POOLED_TICKER,
      horizon: h,
      in: stat(rows.in, MIN_SAMPLE.pooled.in),
      out: stat(rows.out, MIN_SAMPLE.pooled.out),
    }
  })
}

// ── a placebo on the real returns ───────────────────────────────────────────

/** How many times a pooled series' signs are shuffled on each run. */
export const PERMUTATION_DRAWS = 2000

export interface PooledPermutation {
  horizon: SignalHorizon
  /** Null where the sample is too thin for a statistic. */
  in: number | null
  out: number | null
}

/** A small seeded generator (mulberry32): the same shuffles on every run of the same series. */
function seeded(seed: string): () => number {
  let a = 2166136261
  for (let i = 0; i < seed.length; i++) a = Math.imul(a ^ seed.charCodeAt(i), 16777619)
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * The pooled statistic with every event's sign drawn again at random, `draws`
 * times, on the same events, stocks, days and returns. If the signs carry
 * nothing, the real statistic is one more draw. The p is the share of draws
 * (the real one counted among them) whose t is at least as far from zero as
 * the real t. It assumes nothing about how returns are distributed or how
 * they move together: whatever clustering the real quarters have, the
 * shuffled ones have too. An event keeps one drawn sign across horizons.
 */
export function pooledPermutation(
  events: readonly TickerEvent[],
  panel: PricePanel,
  benchmark: string,
  entry: EventEntry,
  seed: string,
  draws = PERMUTATION_DRAWS,
  frozen?: string,
): PooledPermutation[] {
  const next = seeded(seed)
  const flips = Array.from({ length: draws }, () =>
    Int8Array.from({ length: events.length }, () => (next() < 0.5 ? -1 : 1)),
  )
  return SIGNAL_HORIZONS.map((h) => {
    const rows = pooledRows(events, panel, benchmark, entry, h, frozen)
    const p = (sample: typeof rows.in, min: number): number | null => {
      // quarterStat's t, on running sums: this runs `draws` times a sample.
      const quarters = [...new Set(sample.map((r) => r.quarter))]
      const q = quarters.length
      if (q < min) return null
      const slot = new Map(quarters.map((name, i) => [name, i]))
      const at = sample.map((r) => slot.get(r.quarter)!)
      const count = new Float64Array(q)
      for (const i of at) count[i]!++
      const sums = new Float64Array(q)
      const t = (sign: (r: (typeof sample)[number]) => number): number | null => {
        sums.fill(0)
        for (let i = 0; i < sample.length; i++) sums[at[i]!]! += sign(sample[i]!) * sample[i]!.ar
        let mean = 0
        for (let i = 0; i < q; i++) mean += sums[i]! / count[i]!
        mean /= q
        let variance = 0
        for (let i = 0; i < q; i++) variance += (sums[i]! / count[i]! - mean) ** 2
        variance /= q - 1
        return variance > 0 ? mean / Math.sqrt(variance / q) : null
      }
      const real = t((r) => r.sign)
      if (real === null) return null
      let asFar = 1
      for (const flip of flips) {
        const drawn = t((r) => flip[r.event]!)
        if (drawn !== null && Math.abs(drawn) >= Math.abs(real)) asFar++
      }
      return asFar / (draws + 1)
    }
    return {
      horizon: h,
      in: p(rows.in, MIN_SAMPLE.pooled.in),
      out: p(rows.out, MIN_SAMPLE.pooled.out),
    }
  })
}
