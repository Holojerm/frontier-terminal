// The harness over noise. Every series here is made with no relation to the
// returns it is tested against, so a p-value under 0.05 should turn up about
// one time in twenty, whatever the horizon. A test that finds more is too
// easy. One that finds none can never pass anything (harness.ts › overlapInflation
// once did that to every cell with a horizon longer than its spacing).
//
// The made-up market has what makes real returns awkward: a market factor, a
// sector factor every stock shares, fat-tailed noise of each stock's own, and
// volatility that comes in clusters. Seeds are fixed, so the rates are the same
// on every run. This checks the statistics. It can't check the real closes,
// which only production holds.

import { describe, expect, it } from 'vitest'

import {
  eventStudy,
  leadLag,
  pooledEventStudy,
  UNIVERSE,
  type CellResult,
} from '../server/signals/harness'
import { addDays, buildPanel, type PricePanel } from '../server/signals/market'

// Deterministic noise.
function rng(seed: number) {
  let a = seed >>> 0
  const u = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const n = () => Math.sqrt(-2 * Math.log(u() + 1e-12)) * Math.cos(2 * Math.PI * u())
  // Student t with 5 df, unit variance: fat tails.
  const t5 = () => {
    let s = 0
    for (let i = 0; i < 5; i++) s += n() ** 2
    return (n() / Math.sqrt(s / 5)) * Math.sqrt(3 / 5)
  }
  return { u, n, t5 }
}

const TICKERS = Array.from({ length: 20 }, (_, i) => `T${String(i).padStart(2, '0')}`)

/** ~8.6 years of sessions: a market factor, a sector factor the stocks share, fat-tailed own noise, and volatility that clusters. */
function makePanel(seed: number): PricePanel {
  const r = rng(seed)
  const rows: { symbol: string; date: string; close: number }[] = []
  const px: Record<string, number> = { SPY: 100 }
  for (const t of TICKERS) px[t] = 100
  let vol = 1
  let date = '2018-05-01'
  for (let i = 0; i < 2160;) {
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay()
    if (dow !== 0 && dow !== 6) {
      vol = Math.max(0.5, Math.min(3, vol * Math.exp(0.08 * r.n()) * (1 + 0.02 * (1 - vol))))
      const m = 0.01 * vol * r.n()
      const s = 0.012 * vol * r.n()
      px.SPY! *= 1 + m
      rows.push({ symbol: 'SPY', date, close: px.SPY! })
      for (const t of TICKERS) {
        px[t]! *= 1 + 1.2 * m + s + 0.02 * vol * r.t5()
        rows.push({ symbol: t, date, close: px[t]! })
      }
      i++
    }
    date = addDays(date, 1)
  }
  return buildPanel(rows)
}

interface Tally {
  n: number
  p05: number
  p01: number
}
const tally = (): Tally => ({ n: 0, p05: 0, p01: 0 })
function add(t: Tally, p: number | null) {
  if (p === null) return
  t.n++
  if (p < 0.05) t.p05++
  if (p < 0.01) t.p01++
}
const show = (t: Tally) =>
  t.n
    ? `${((100 * t.p05) / t.n).toFixed(1)}% / ${((100 * t.p01) / t.n).toFixed(1)}% (n ${t.n})`
    : 'none'

function collect(into: Map<string, Tally>, key: string, cells: CellResult[]) {
  for (const c of cells) {
    for (const sample of ['in', 'out'] as const) {
      const k = `${key} h${c.horizon} ${sample}`
      if (!into.has(k)) into.set(k, tally())
      if (c[sample].status === 'ok') add(into.get(k)!, c[sample].p_value)
    }
  }
}

describe('the harness over noise', () => {
  it('finds p < 0.05 about one time in twenty, never far more and never not at all', () => {
    const out = new Map<string, Tally>()
    const PANELS = 6
    for (let ps = 0; ps < PANELS; ps++) {
      const panel = makePanel(1000 + ps)
      const r = rng(77 + ps)
      const first = panel.dates[0]!
      // Weekly noise series (autocorrelated changes), 4 years and 8 years.
      for (let k = 0; k < 40; k++) {
        for (const [label, weeks, start, rho] of [
          ['weekly-200w', 200, 230, 0.3],
          ['weekly-430w', 430, 2, 0.3],
          ['weekly-200w-white', 200, 230, 0],
          ['weekly-200w-persistent', 200, 230, 0.85],
          ['weekly-90w', 90, 340, 0.3],
        ] as const) {
          let x = 0
          const changes = Array.from({ length: weeks }, (_, w) => {
            x = rho * x + r.n()
            const period = addDays(first, 7 * (start + w))
            return { period, available: addDays(period, 6), x }
          })
          collect(out, `leadlag ${label}`, leadLag(changes, panel, TICKERS.slice(0, 4), 'SPY'))
        }
        let m = 0
        const months = Array.from({ length: 100 }, (_, i) => {
          m = 0.3 * m + r.n()
          const period = addDays(first, 30 * (i + 1))
          return { period, available: addDays(period, 20), x: m }
        })
        collect(out, 'leadlag monthly-100', leadLag(months, panel, TICKERS.slice(0, 4), 'SPY'))
        // Monthly, 40 months (the wave 2 shape).
        collect(
          out,
          'leadlag monthly-40',
          leadLag(months.slice(60), panel, TICKERS.slice(0, 4), 'SPY'),
        )
        // Quarterly, 34 quarters (the wave 1 shape), public 35 days after the quarter.
        const quarters = Array.from({ length: 33 }, (_, i) => {
          const period = addDays(first, 91 * (i + 1))
          return { period, available: addDays(period, 35), x: r.n() }
        })
        collect(out, 'leadlag quarterly-33', leadLag(quarters, panel, TICKERS.slice(0, 4), 'SPY'))
        // 36 random event days, unsigned and signed.
        const events = Array.from({ length: 36 }, () => ({
          date: panel.dates[20 + Math.floor(r.u() * (panel.dates.length - 100))]!,
          value: r.u() < 0.5 ? 1 : -1,
        }))
        collect(
          out,
          'event unsigned-36',
          eventStudy(events, panel, TICKERS.slice(0, 2), 'SPY', false),
        )
        collect(out, 'event signed-36', eventStudy(events, panel, TICKERS.slice(0, 2), 'SPY', true))
      }
      // Pooled: 20 companies report within the same three weeks each quarter, random signs.
      for (let k = 0; k < 120; k++) {
        const events: { date: string; ticker: string; value: number }[] = []
        for (let q = 4; q < 33; q++) {
          for (const t of TICKERS) {
            if (r.u() < 0.2) continue
            const session = q * 63 + 15 + Math.floor(r.u() * 15)
            if (session >= panel.dates.length - 1) continue
            events.push({ date: panel.dates[session]!, ticker: t, value: r.u() < 0.5 ? 1 : -1 })
          }
        }
        collect(out, 'pooled SPY before', pooledEventStudy(events, panel, 'SPY', 'before'))
        collect(out, 'pooled UNIVERSE before', pooledEventStudy(events, panel, UNIVERSE, 'before'))
        collect(out, 'pooled UNIVERSE on', pooledEventStudy(events, panel, UNIVERSE, 'on'))
      }
    }
    const rate = (key: string) => {
      const t = out.get(key)
      if (!t || !t.n) throw new Error(`no results for ${key}`)
      return t.p05 / t.n
    }
    const report = [...out.entries()]
      .sort()
      .map(([k, t]) => `${k.padEnd(38)} ${show(t)}`)
      .join('\n')

    // Nothing lets through more than three standard errors over the nominal rate, at each
    // statistic's own count: 7.1% at 960 results (6 panels × 40 series × 4 tickers), 7.4%
    // at 720 (pooled, 6 × 120) and 8.0% at 480 (events, 6 × 40 × 2). The highest here is
    // 6.8% (a persistent weekly signal at 5 days). The bars on /signals sit near p 0.01 and
    // below, so the 1% tail is held the same way. Results within a key share a panel, so
    // the binomial error understates the spread a little: a cap at two errors would sit on
    // rates the 6 panels give by chance.
    const capAt = (rate: number, n: number) => rate + 3 * Math.sqrt((rate * (1 - rate)) / n)
    for (const [key, t] of out) {
      if (t.n < 400) continue
      expect(t.p05 / t.n, `${key}\n${report}`).toBeLessThanOrEqual(capAt(0.05, t.n))
      expect(t.p01 / t.n, `${key}\n${report}`).toBeLessThanOrEqual(capAt(0.01, t.n))
    }
    // Where returns don't overlap, the rate is the textbook one.
    for (const key of [
      'leadlag weekly-200w h1 out',
      'leadlag weekly-200w h5 out',
      'leadlag weekly-430w h5 out',
      'leadlag monthly-100 h20 out',
      'leadlag monthly-40 h20 out',
      'leadlag quarterly-33 h20 out',
      'event unsigned-36 h1 out',
      'event signed-36 h5 out',
    ]) {
      expect(rate(key), `${key}\n${report}`).toBeGreaterThanOrEqual(0.025)
    }
    // Pooled events, by calendar quarter: the test the one result that holds rests on.
    for (const [key] of out) {
      if (key.startsWith('pooled'))
        expect(rate(key), `${key}\n${report}`).toBeGreaterThanOrEqual(0.03)
    }
    // Where they do overlap, a cell can still pass. Each of these found nothing in 960.
    expect(rate('leadlag weekly-200w h20 out'), report).toBeGreaterThanOrEqual(0.02)
    expect(rate('leadlag weekly-430w h20 out'), report).toBeGreaterThanOrEqual(0.02)
    expect(rate('leadlag weekly-430w h60 out'), report).toBeGreaterThanOrEqual(0.01)
    expect(rate('leadlag monthly-100 h60 out'), report).toBeGreaterThanOrEqual(0.02)
    expect(rate('event signed-36 h60 out'), report).toBeGreaterThanOrEqual(0.01)
    // A signal that holds its level for months is the hard case for the correction.
    expect(rate('leadlag weekly-200w-persistent h20 out'), report).toBeLessThanOrEqual(0.07)
    expect(rate('leadlag weekly-200w-persistent h60 out'), report).toBeLessThanOrEqual(0.07)

    const all = [...out.values()].filter((t) => t.n >= 400)
    const mean = all.reduce((s, t) => s + t.p05 / t.n, 0) / all.length
    expect(mean, report).toBeGreaterThan(0.035)
    expect(mean, report).toBeLessThan(0.055)
  }, 120_000)
})
