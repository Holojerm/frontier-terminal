import { describe, expect, it } from 'vitest'

import {
  abnormalReturn,
  changesOf,
  overlapInflation,
  eventDays,
  eventStudy,
  holdoutFrom,
  leadLag,
  pearson,
  periodKey,
  pooledEventStudy,
  pooledPermutation,
  quarterOf,
  resample,
  sessionAfter,
  sessionBefore,
  twoSidedP,
  UNIVERSE,
  type Point,
} from '../server/signals/harness'
import { addDays, buildPanel, type PricePanel } from '../server/signals/market'

/** Weekday sessions from `start`, with SPY flat and TICK's closes from `close(i)`. */
function panelOf(start: string, sessions: number, close: (i: number) => number): PricePanel {
  const rows: { symbol: string; date: string; close: number }[] = []
  let date = start
  for (let i = 0; i < sessions;) {
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay()
    if (dow !== 0 && dow !== 6) {
      rows.push({ symbol: 'SPY', date, close: 100 })
      rows.push({ symbol: 'TICK', date, close: close(i) })
      i++
    }
    date = addDays(date, 1)
  }
  return buildPanel(rows)
}

describe('periods', () => {
  it('names a week by its Monday and a month by its first day', () => {
    expect(periodKey('2026-11-20', 'week')).toBe('2026-11-16')
    expect(periodKey('2026-11-16', 'week')).toBe('2026-11-16')
    expect(periodKey('2026-11-22', 'week')).toBe('2026-11-16')
    expect(periodKey('2026-11-20', 'month')).toBe('2026-11-01')
  })

  it('sums only whole weeks and keeps the last value otherwise', () => {
    const days: Point[] = []
    for (let i = 0; i < 10; i++) days.push({ date: addDays('2026-11-02', i), value: 1 })
    expect(resample(days, 'week', 'sum')).toEqual([{ date: '2026-11-02', value: 7 }])
    expect(resample(days, 'week', 'last').map((p) => p.date)).toEqual(['2026-11-02', '2026-11-09'])
  })

  it('averages a period over half its days', () => {
    const days: Point[] = []
    for (let i = 0; i < 4; i++) days.push({ date: addDays('2026-11-02', i), value: i })
    expect(resample(days, 'week', 'mean')).toEqual([{ date: '2026-11-02', value: 1.5 }])
    expect(resample(days.slice(0, 3), 'week', 'mean')).toEqual([])
  })

  it('makes one change per consecutive pair, dated when it was public', () => {
    const weeks: Point[] = [
      { date: '2026-10-05', value: 100 },
      { date: '2026-10-12', value: 110 },
      // 2026-10-19 missing: the chain breaks
      { date: '2026-10-26', value: 120 },
      { date: '2026-11-02', value: 120 },
    ]
    const changes = changesOf(weeks, 'level', 'week', 1)
    expect(changes.map((c) => c.period)).toEqual(['2026-10-12', '2026-11-02'])
    expect(changes[0]!.x).toBeCloseTo(Math.log(1.1))
    // Week of 12 Oct ends Sunday the 18th; public a day later.
    expect(changes[0]!.available).toBe('2026-10-19')
    expect(changesOf(weeks, 'share', 'week', 0)[0]!.x).toBe(10)
  })

  it('dates a change on the day its source says it was public, before the period ends', () => {
    // Korea's first 10 days of November, released on the 11th; October's stated no time.
    const months = resample(
      [
        { date: '2026-10-01', value: 170.9 },
        { date: '2026-11-01', value: 331.2, available: '2026-11-11' },
      ],
      'month',
      'last',
    )
    expect(changesOf(months, 'change', 'month', 0).map((c) => [c.period, c.available])).toEqual([
      ['2026-10-01', '2026-10-31'],
      ['2026-11-01', '2026-11-11'],
    ])
  })
})

describe('sessions and returns', () => {
  const dates = ['2026-11-16', '2026-11-17', '2026-11-18']

  it('enters on the session after the figure is public, and measures an event from the close before it', () => {
    expect(sessionAfter(dates, '2026-11-16')).toBe(1)
    expect(sessionAfter(dates, '2026-11-15')).toBe(0)
    expect(sessionBefore(dates, '2026-11-17')).toBe(0)
    expect(sessionBefore(dates, '2026-11-16')).toBe(-1)
  })

  it('measures against the other stocks in the panel when asked, leaving out itself and the index funds', () => {
    const rows: { symbol: string; date: string; close: number }[] = []
    const day = (date: string, closes: Record<string, number>) => {
      for (const [symbol, close] of Object.entries(closes)) rows.push({ symbol, date, close })
    }
    // TICK doubles; five others rise 10%; SPY and QQQ would drag the average if counted.
    const others = { A: 100, B: 100, C: 100, D: 100, E: 100 }
    day('2026-11-16', { SPY: 100, QQQ: 100, TICK: 100, ...others })
    day('2026-11-17', {
      SPY: 50,
      QQQ: 50,
      TICK: 200,
      ...Object.fromEntries(Object.keys(others).map((s) => [s, 110])),
    })
    const panel = buildPanel(rows)
    expect(abnormalReturn(panel, 'TICK', UNIVERSE, 0, 1)).toBeCloseTo(2 - 1.1)
    // Against SPY the same move reads 2 - 0.5.
    expect(abnormalReturn(panel, 'TICK', 'SPY', 0, 1)).toBeCloseTo(1.5)
    // One of the five against the other four and TICK.
    expect(abnormalReturn(panel, 'A', UNIVERSE, 0, 1)).toBeCloseTo(1.1 - (4 * 1.1 + 2) / 5)
    // Too few others with both closes: no benchmark, so no return.
    const thin = buildPanel(rows.filter((r) => !['C', 'D', 'E'].includes(r.symbol)))
    expect(abnormalReturn(thin, 'TICK', UNIVERSE, 0, 1)).toBeNull()
  })

  it('is the ticker’s return less the benchmark’s, null past the panel', () => {
    const panel = panelOf('2026-11-16', 3, (i) => 100 + 10 * i)
    expect(abnormalReturn(panel, 'TICK', 'SPY', 0, 1)).toBeCloseTo(0.1)
    expect(abnormalReturn(panel, 'TICK', 'SPY', 1, 5)).toBeNull()
    expect(abnormalReturn(panel, 'NOPE', 'SPY', 0, 1)).toBeNull()
  })
})

describe('statistics', () => {
  it('computes Pearson correlation', () => {
    expect(pearson([1, 2, 3, 4], [2, 4, 6, 8])).toBeCloseTo(1)
    expect(pearson([1, 2, 3, 4], [8, 6, 4, 2])).toBeCloseTo(-1)
    expect(pearson([1, 1, 1], [1, 2, 3])).toBeNull()
  })

  it('gives Student t p-values', () => {
    // t = 2.228 at 10 df is the two-sided 5% critical value.
    expect(twoSidedP(2.228, 10)!).toBeCloseTo(0.05, 3)
    expect(twoSidedP(0, 10)!).toBeCloseTo(1, 6)
    expect(twoSidedP(1.96, 100_000)!).toBeCloseTo(0.05, 3)
  })

  it('shrinks the sample by the overlap only as far as the weights on the returns repeat', () => {
    const weekly = Array.from({ length: 40 }, (_, i) => i * 5)
    const ones = weekly.map(() => 1)
    // A plain mean of 20-session returns entered every 5 loses the whole overlap: 4 to 1.
    expect(overlapInflation(weekly, ones, 20)).toBeCloseTo(4, 0)
    // 12 to 1 in a long series; a little less in 40 weeks, where the ends overlap less.
    const twelve = overlapInflation(weekly, ones, 60)
    expect(twelve).toBeGreaterThan(10)
    expect(twelve).toBeLessThanOrEqual(12)
    // No overlap, nothing lost.
    expect(overlapInflation(weekly, ones, 5)).toBe(1)
    expect(overlapInflation(weekly, ones, 1)).toBe(1)
    // Weights that say nothing about the next one lose far less than a plain mean does.
    const scattered = weekly.map((_, i) => ((i * 7919) % 13) - 6)
    expect(overlapInflation(weekly, scattered, 20)).toBeLessThan(2)
    // Weights that hold their sign for long runs lose nearly as much as a plain mean.
    const runs = weekly.map((_, i) => (Math.floor(i / 10) % 2 ? 1 : -1))
    expect(overlapInflation(weekly, runs, 20)).toBeGreaterThan(2.5)
    // Events bunched closer than the median gap still count their real overlap.
    const bunched = [0, 2, 4, 6, 100, 200, 300, 400, 500]
    expect(
      overlapInflation(
        bunched,
        bunched.map(() => 1),
        20,
      ),
    ).toBeGreaterThan(1.5)
    // Never under one.
    const flipping = weekly.map((_, i) => (i % 2 ? 1 : -1))
    expect(overlapInflation(weekly, flipping, 10)).toBe(1)
  })

  it('has no correlation with one value repeated, whatever its mean rounds to', () => {
    const same = Array.from({ length: 30 }, () => 0.1 + 0.2)
    const xs = same.map((_, i) => (i * 7) % 5)
    expect(pearson(xs, same)).toBeNull()
    expect(pearson(same, xs)).toBeNull()
  })

  it('holds out the newest third', () => {
    const dates = Array.from({ length: 30 }, (_, i) => addDays('2026-01-01', i))
    expect(holdoutFrom(dates)).toBe(dates[20])
    expect(holdoutFrom([])).toBeNull()
  })

  it('freezes a registered series’ cut where it was on the registration day', () => {
    const dates = Array.from({ length: 30 }, (_, i) => addDays('2026-01-01', i))
    const registered = dates[29]!
    const cut = holdoutFrom(dates, registered)
    expect(cut).toBe(dates[20])
    // A year of new figures later, the cut hasn't moved: every new one is held out.
    const later = [...dates, ...Array.from({ length: 365 }, (_, i) => addDays('2026-02-01', i))]
    expect(holdoutFrom(later, registered)).toBe(cut)
    expect(holdoutFrom(later)).not.toBe(cut)
  })

  it('gives a series registered before its history the minimum in sample first', () => {
    const dates = Array.from({ length: 30 }, (_, i) => addDays('2026-01-01', i))
    expect(holdoutFrom(dates, '2025-12-31', 20)).toBe(dates[20])
    expect(holdoutFrom(dates.slice(0, 20), '2025-12-31', 20)).toBeNull()
    // Where the registration day knew more than the minimum, its own two-thirds stand.
    expect(holdoutFrom(dates, dates[29], 5)).toBe(dates[20])
  })
})

describe('lead-lag', () => {
  // A signal whose change each week is next week's abnormal move.
  const weeks = 60
  const moves = Array.from({ length: weeks }, (_, i) => ((i * 7919) % 13) / 100 - 0.06)
  const panel = panelOf('2025-01-06', weeks * 5 + 80, (i) => {
    let p = 100
    for (let w = 0; w < Math.floor(i / 5); w++) p *= 1 + moves[w]!
    return p
  })

  it('finds a planted one-week lead out of sample, far more plainly at one week than at twelve', () => {
    const changes = Array.from({ length: weeks - 2 }, (_, w) => ({
      period: addDays('2025-01-06', 7 * w),
      // Public on Sunday, so the entry is Monday's close of week w + 1.
      available: addDays('2025-01-06', 7 * w + 6),
      // The planted move plus a little noise, so r is high but not exactly 1.
      x: moves[w + 1]! + ((w * 31) % 7) / 2000,
    }))
    const cells = leadLag(changes, panel, ['TICK'], 'SPY')
    const week = cells.find((c) => c.horizon === 5)!
    expect(week.in.status).toBe('ok')
    expect(week.out.status).toBe('ok')
    expect(week.out.estimate!).toBeGreaterThan(0.9)
    expect(week.out.p_value!).toBeLessThan(0.001)
    expect(week.in.n + week.out.n).toBe(changes.length)
    // The lead is one week long. Sixty sessions hold it under eleven more weeks of noise.
    const quarter = cells.find((c) => c.horizon === 60)!.out
    expect(quarter.status === 'thin' || quarter.p_value! > week.out.p_value! * 1000).toBe(true)
  })

  it('leaves out changes older than the panel, and splits the hold-out over the rest', () => {
    const dated = Array.from({ length: weeks - 2 }, (_, w) => ({
      period: addDays('2025-01-06', 7 * w),
      available: addDays('2025-01-06', 7 * w + 6),
      x: moves[w + 1]! + ((w * 31) % 7) / 2000,
    }))
    // Three years of weekly changes from before the first session.
    const older = Array.from({ length: 150 }, (_, w) => ({
      period: addDays('2022-01-03', 7 * w),
      available: addDays('2022-01-03', 7 * w + 6),
      x: ((w * 17) % 11) / 100,
    }))
    const alone = leadLag(dated, panel, ['TICK'], 'SPY')
    expect(leadLag([...older, ...dated], panel, ['TICK'], 'SPY')).toEqual(alone)
    // Every change older than the panel: nothing to test, not 150 copies of one return.
    const cell = leadLag(older, panel, ['TICK'], 'SPY')[0]!
    expect(cell.in).toMatchObject({ status: 'thin', n: 0, estimate: null })
    expect(cell.out).toMatchObject({ status: 'thin', n: 0, estimate: null })
  })

  it('counts changes made public on one day as one return', () => {
    // Twelve months a release, three releases in sample: 36 changes on 3 returns.
    const batched = Array.from({ length: 72 }, (_, m) => ({
      period: addDays('2025-01-06', m),
      available: addDays('2025-01-06', 7 * 8 * Math.floor(m / 12) + 6),
      x: ((m * 37) % 17) / 100,
    }))
    const day = leadLag(batched, panel, ['TICK'], 'SPY').find((c) => c.horizon === 1)!
    expect(day.in.n).toBeGreaterThanOrEqual(MIN_SAMPLE.lead_lag.in)
    // Three returns leave one degree of freedom, which no p-value here can clear.
    expect(day.in.status === 'thin' || day.in.p_value! > 0.05).toBe(true)
    expect(day.out.status).toBe('thin')
  })

  it('splits the hold-out over each ticker’s own history, so a late listing keeps both halves', () => {
    // LATE has no close for the first 30 weeks of TICK's 60.
    const rows: { symbol: string; date: string; close: number }[] = []
    panel.dates.forEach((date, i) => {
      rows.push({ symbol: 'SPY', date, close: 100 })
      rows.push({ symbol: 'TICK', date, close: panel.close.get('TICK')![i]! })
      if (i >= 150) rows.push({ symbol: 'LATE', date, close: panel.close.get('TICK')![i]! })
    })
    const both = buildPanel(rows)
    const changes = Array.from({ length: weeks - 2 }, (_, w) => ({
      period: addDays('2025-01-06', 7 * w),
      available: addDays('2025-01-06', 7 * w + 6),
      x: moves[w + 1]! + ((w * 31) % 7) / 2000,
    }))
    const cells = leadLag(changes, both, ['TICK', 'LATE'], 'SPY')
    const late = cells.find((c) => c.ticker === 'LATE' && c.horizon === 5)!
    // 29 weeks from its listing on: 19 in sample and 10 held out, not all 29 held out.
    expect(late.in.n + late.out.n).toBe(29)
    expect(late.out.n).toBe(10)
    expect(late.in.from! >= both.dates[149]!).toBe(true)
    expect(late.in.to! < late.out.from!).toBe(true)
    // The ticker with the whole history is scored as it was alone.
    expect(cells.filter((c) => c.ticker === 'TICK')).toEqual(
      leadLag(changes, panel, ['TICK'], 'SPY'),
    )
    // A ticker with no closes has nothing to test.
    expect(leadLag(changes, both, ['NOPE'], 'SPY')[0]!.out).toMatchObject({ status: 'thin', n: 0 })
  })

  it('reads thin under the minimum sample, with no number', () => {
    const few = Array.from({ length: MIN_SAMPLE.lead_lag.in }, (_, w) => ({
      period: addDays('2025-01-06', 7 * w),
      available: addDays('2025-01-06', 7 * w + 6),
      x: w,
    }))
    const cell = leadLag(few, panel, ['TICK'], 'SPY')[0]!
    expect(cell.out.status).toBe('thin')
    expect(cell.out.estimate).toBeNull()
    expect(cell.in.status).toBe('thin')
  })
})

describe('event study', () => {
  // TICK jumps 2% on the session of each event, and is flat otherwise.
  const eventSessions = Array.from({ length: 15 }, (_, i) => 10 + i * 12)
  const panel = panelOf(
    '2025-01-06',
    220,
    (i) => 100 * 1.02 ** eventSessions.filter((s) => s <= i).length,
  )
  const events = eventSessions.map((s) => ({
    date: panel.dates[s]!,
    value: s % 24 === 10 ? 1 : -1,
  }))

  it('averages the abnormal return from the close before each event', () => {
    const day = eventStudy(events, panel, ['TICK'], 'SPY', false).find((c) => c.horizon === 1)!
    expect(day.in.status).toBe('ok')
    expect(day.in.estimate!).toBeCloseTo(0.02, 6)
    expect(day.in.n + day.out.n).toBe(15)
  })

  it('signs each event by its value when the series is signed', () => {
    const signed = eventStudy(events, panel, ['TICK'], 'SPY', true).find((c) => c.horizon === 1)!
    const all = [...events]
    const ins = all.slice(0, 10)
    const expected = ins.reduce((s, e) => s + Math.sign(e.value) * 0.02, 0) / ins.length
    expect(signed.in.estimate!).toBeCloseTo(expected, 6)
  })

  it('splits the hold-out over the events the panel can date', () => {
    const older = Array.from({ length: 40 }, (_, i) => ({
      date: addDays('2023-01-02', i * 9),
      value: 1,
    }))
    expect(eventStudy([...older, ...events], panel, ['TICK'], 'SPY', false)).toEqual(
      eventStudy(events, panel, ['TICK'], 'SPY', false),
    )
  })

  it('folds same-day events into one', () => {
    expect(
      eventDays([
        { date: '2026-11-02', value: 1 },
        { date: '2026-11-02', value: 1 },
        { date: '2026-11-01', value: 1 },
      ]),
    ).toEqual([
      { date: '2026-11-01', value: 1 },
      { date: '2026-11-02', value: 2 },
    ])
  })
})

describe('pooled event study', () => {
  // Two stocks over about 14 quarters. Every 20 sessions one of them has an event: it moves
  // 1 to 3% with the event's sign that session and half as far again the session after.
  const SESSIONS = 900
  const size = (k: number) => 0.01 + ((k * 7) % 5) / 200
  const sign = (k: number) => (k % 3 === 0 ? -1 : 1)
  const eventAt = (k: number) => 10 + k * 20
  const EVENTS = Math.floor((SESSIONS - 80) / 20)
  const closes = (ticker: 'AAA' | 'BBB') => {
    const out: number[] = []
    let p = 100
    for (let i = 0; i < SESSIONS; i++) {
      for (let k = 0; k < EVENTS; k++) {
        if ((k % 2 === 0 ? 'AAA' : 'BBB') !== ticker) continue
        if (i === eventAt(k)) p *= 1 + sign(k) * size(k)
        if (i === eventAt(k) + 1) p *= 1 + (sign(k) * size(k)) / 2
      }
      out.push(p)
    }
    return out
  }
  const rows: { symbol: string; date: string; close: number }[] = []
  const series = { AAA: closes('AAA'), BBB: closes('BBB') }
  let date = '2022-01-03'
  for (let i = 0; i < SESSIONS;) {
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay()
    if (dow !== 0 && dow !== 6) {
      rows.push({ symbol: 'SPY', date, close: 100 })
      rows.push({ symbol: 'AAA', date, close: series.AAA[i]! })
      // BBB lists 100 sessions in.
      if (i >= 100) rows.push({ symbol: 'BBB', date, close: series.BBB[i]! })
      i++
    }
    date = addDays(date, 1)
  }
  const panel = buildPanel(rows)
  const events = Array.from({ length: EVENTS }, (_, k) => ({
    date: panel.dates[eventAt(k)]!,
    ticker: k % 2 === 0 ? 'AAA' : 'BBB',
    value: sign(k) * 0.03,
  }))
  // BBB's events before it listed have no return.
  const scored = events.flatMap((e, k) => (e.ticker === 'BBB' && eventAt(k) <= 100 ? [] : [k]))

  /**
   * The mean of the quarter means of `value(k)`, over the quarters `keep` picks by rank.
   * `entry` is the session each event's return starts at, against the event's own.
   */
  const quarterMean = (
    value: (k: number) => number,
    keep: (rank: number, n: number) => boolean,
    entry = -1,
  ) => {
    const by = new Map<string, number[]>()
    for (const k of scored) {
      const q = quarterOf(panel.dates[eventAt(k) + entry]!)
      by.set(q, [...(by.get(q) ?? []), value(k)])
    }
    const quarters = [...by.keys()].sort()
    const means = quarters
      .filter((_, i) => keep(i, quarters.length))
      .map((q) => by.get(q)!.reduce((s, v) => s + v, 0) / by.get(q)!.length)
    return { mean: means.reduce((s, v) => s + v, 0) / means.length, quarters: means.length }
  }

  it('names a date’s calendar quarter', () => {
    expect(quarterOf('2026-03-31')).toBe('2026Q1')
    expect(quarterOf('2026-10-01')).toBe('2026Q4')
  })

  it('signs each event on its own stock and averages by quarter, under one pooled ticker', () => {
    const cells = pooledEventStudy(events, panel, 'SPY', 'before')
    expect(cells.map((c) => [c.ticker, c.horizon])).toEqual(
      SIGNAL_HORIZONS.map((h) => [POOLED_TICKER, h]),
    )
    const day = cells.find((c) => c.horizon === 1)!
    expect(day.in.n + day.out.n).toBe(scored.length)
    const inSample = quarterMean(size, (i, n) => i < Math.floor((n * 2) / 3))
    const held = quarterMean(size, (i, n) => i >= Math.floor((n * 2) / 3))
    expect(inSample.quarters).toBeGreaterThanOrEqual(MIN_SAMPLE.pooled.in)
    expect(held.quarters).toBeGreaterThanOrEqual(MIN_SAMPLE.pooled.out)
    expect(day.in.status).toBe('ok')
    expect(day.in.estimate!).toBeCloseTo(inSample.mean, 6)
    expect(day.out.estimate!).toBeCloseTo(held.mean, 6)
    // Every signed move is positive, so the quarters agree and the p is tiny.
    expect(day.out.p_value!).toBeLessThan(0.01)
    expect(day.in.to! < day.out.from!).toBe(true)
  })

  it('measures from the close after the event when asked, leaving the event’s own move out', () => {
    const after = pooledEventStudy(events, panel, 'SPY', 'after').find((c) => c.horizon === 1)!
    // The session after an event's date holds the half-size follow-on move; from that
    // session's close on the stock is flat.
    expect(after.in.status).toBe('thin')
    const before2 = pooledEventStudy(events, panel, 'SPY', 'before').find((c) => c.horizon === 5)!
    const whole = quarterMean(
      (k) => (1 + size(k)) * (1 + size(k) / 2) - 1,
      (i, n) => i < Math.floor((n * 2) / 3),
    )
    // Positive and negative events compound differently, so compare to a few basis points.
    expect(before2.in.estimate!).toBeCloseTo(whole.mean, 3)
  })

  it('measures from the close of the event’s own session when the event is dated to it', () => {
    // Dated to the session that trades it, `before` holds that session's move and `on`
    // starts at its close: the half-size follow-on, and nothing of the event's own move.
    const on = pooledEventStudy(events, panel, 'SPY', 'on').find((c) => c.horizon === 1)!
    const follow = quarterMean(
      (k) => size(k) / 2,
      (i, n) => i < Math.floor((n * 2) / 3),
      0,
    )
    expect(on.in.estimate!).toBeCloseTo(follow.mean, 6)
    // A weekend date enters at the next session's close, as Monday's date does.
    const friday = panel.dates.find((d) => new Date(`${d}T00:00:00Z`).getUTCDay() === 5)!
    const weekend = [{ date: addDays(friday, 1), ticker: 'AAA', value: 1 }]
    const monday = [{ date: addDays(friday, 3), ticker: 'AAA', value: 1 }]
    const counted = (list: typeof weekend) =>
      pooledEventStudy(list, panel, 'SPY', 'on').map((c) => c.in.n + c.out.n)
    expect(counted(weekend)).toEqual([1, 1, 1, 1])
    expect(counted(weekend)).toEqual(counted(monday))
  })

  it('finds a real effect rarer than any shuffle of its signs, and noise no rarer than its shuffles', () => {
    const draws = 400
    // Every event moves its stock with its sign: no shuffle does as well.
    const real = pooledPermutation(events, panel, 'SPY', 'before', 'seed-a', draws)
    const day = real.find((c) => c.horizon === 1)!
    expect(day.in).toBeCloseTo(1 / (draws + 1), 6)
    expect(day.out).toBeCloseTo(1 / (draws + 1), 6)
    // The same events with signs that say nothing about the move.
    const noise = events.map((e, k) => ({ ...e, value: (k * 7919) % 5 < 2 ? 1 : -1 }))
    const placebo = pooledPermutation(noise, panel, 'SPY', 'before', 'seed-a', draws)
    expect(placebo.find((c) => c.horizon === 1)!.in!).toBeGreaterThan(0.05)
    // One seed, one answer; and the shuffle agrees with the t-test on what is rare.
    expect(pooledPermutation(events, panel, 'SPY', 'before', 'seed-a', draws)).toEqual(real)
    const cell = pooledEventStudy(events, panel, 'SPY', 'before').find((c) => c.horizon === 1)!
    expect(cell.out.p_value!).toBeLessThan(0.01)
    // Too few quarters for a statistic: no p to give.
    const few = pooledPermutation(events.slice(0, 12), panel, 'SPY', 'before', 'seed-a', draws)
    expect(few[0]).toMatchObject({ in: null, out: null })
  })

  it('reads thin with too few quarters, and skips an event with no sign', () => {
    const few = pooledEventStudy(events.slice(0, 12), panel, 'SPY', 'before')
    expect(few[0]!.in.status).toBe('thin')
    expect(few[0]!.out.status).toBe('thin')
    const unsigned = events.map((e) => ({ ...e, value: 0 }))
    expect(pooledEventStudy(unsigned, panel, 'SPY', 'before')[0]!.in.n).toBe(0)
  })
})

describe('the sign shuffle against the pooled t-test', () => {
  it('uses the statistic the pooled study reports', () => {
    // Two quarters' worth is too thin; the same panel and events as a real pooled run
    // must give a shuffle p near the t-test's when the effect is modest.
    const rows: { symbol: string; date: string; close: number }[] = []
    let date = '2022-01-03'
    let a = 100
    const moves: number[] = []
    for (let i = 0; i < 900;) {
      const dow = new Date(`${date}T00:00:00Z`).getUTCDay()
      if (dow !== 0 && dow !== 6) {
        // A deterministic wobble of about 1% a day.
        const m = (((i * 2654435761) >>> 0) % 2001) / 100000 - 0.01
        moves.push(m)
        a *= 1 + m
        rows.push({ symbol: 'SPY', date, close: 100 })
        rows.push({ symbol: 'AAA', date, close: a })
        i++
      }
      date = addDays(date, 1)
    }
    const panel = buildPanel(rows)
    // An event every 9 sessions, signed by the next day's move 6 times in 10: a weak effect.
    const events = Array.from({ length: 95 }, (_, k) => {
      const s = 5 + k * 9
      const right = k % 10 < 6
      return {
        date: panel.dates[s]!,
        ticker: 'AAA',
        value: (moves[s]! >= 0 ? 1 : -1) * (right ? 1 : -1),
      }
    })
    const cell = pooledEventStudy(events, panel, 'SPY', 'before').find((c) => c.horizon === 1)!
    const shuffle = pooledPermutation(events, panel, 'SPY', 'before', 'weak', 3000).find(
      (c) => c.horizon === 1,
    )!
    expect(cell.in.status).toBe('ok')
    // Same statistic, two routes to a p: within a factor of three of each other.
    const ratio = shuffle.in! / cell.in.p_value!
    expect(ratio).toBeGreaterThan(1 / 3)
    expect(ratio).toBeLessThan(3)
  })
})
