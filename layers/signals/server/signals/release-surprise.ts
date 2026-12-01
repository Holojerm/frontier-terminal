// Guidance surprises and guidance revisions dated at the earnings release.
// Pure, so tests drive it with made-up filings.
//
// guidance_resolutions dates each settled figure at the 10-Q or 10-K that
// printed it, which trails the release by a day to two weeks. The release is
// the earnings 8-K (item 2.02) the company filed after the period ended
// (call_documents, kind exhibit), and that is the day the figure was public.
//
// A surprise is one event a company a release: the newest guidance given
// before it for the shortest period it settles (the quarter over the fiscal
// year). Its value is the error against the guided midpoint less the median
// of that company's earlier errors. Companies guide low and the market
// expects the usual beat, so only a beat larger than usual is news. A
// company's first releases, before it has MIN_PRIOR earlier errors, give no
// event.
//
// A revision is one event a company a call: the midpoint it guided for a
// period against the midpoint it gave for the same period on its call before,
// positive for a raise. A reaffirmed figure is no event.
//
// Timed events are dated to the session that first trades the release
// (reactionSession), from EDGAR's acceptance time. A release with no time on
// record gives no timed event.

import { addDays, easternDst } from './market'
import type { TickerEvent } from './harness'

export interface SettledGuidance {
  guidance_id: string
  ticker: string
  /** Actual less the guided midpoint, over the midpoint. */
  error_share: number
  /** The 10-Q or 10-K that printed the figure. */
  filed: string
  /** The call that gave the guidance. */
  guided: string
  period_start: string
  period_end: string
}

export interface ReleaseDay {
  ticker: string
  date: string
  /** When EDGAR accepted the earnings filing, in UTC. */
  accepted?: string | null
}

/** One guided figure as a call stated it (filed_guidance). */
export interface GuidedFigure {
  ticker: string
  /** The call's date. */
  guided: string
  period_start: string
  period_end: string
  low: number
  high: number
  /** USD, or a percentage (percent, growth_yoy, growth_qoq). */
  unit: string
  /** range | about | at_least | at_most. Only a range or an about has a midpoint. */
  bound: string
}

/** Earlier errors a company needs before its usual error is a number. */
export const MIN_PRIOR = 4

/** A release later than this after the period's end is some other filing. */
const RELEASE_WITHIN_DAYS = 100

/** A dollar midpoint moved by more than this share isn't the same measure. */
const MAX_REVISION = 0.5

/** The US close, in Eastern hours. */
const CLOSE_HOUR = 16

function median(values: readonly number[]): number {
  const s = [...values].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2
}

const days = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

/**
 * The date of the session that first trades a filing accepted at `accepted`
 * (UTC): its Eastern date when it came before the 16:00 close, else the day
 * after. A weekend or holiday date resolves to the next session in the panel.
 */
export function reactionSession(accepted: string): string {
  const utc = Date.parse(accepted)
  const offset = easternDst(accepted.slice(0, 10)) ? 4 : 5
  const eastern = new Date(utc - offset * 3_600_000)
  const date = eastern.toISOString().slice(0, 10)
  return eastern.getUTCHours() < CLOSE_HOUR ? date : addDays(date, 1)
}

interface Release {
  date: string
  /** The earliest acceptance among that day's earnings filings. */
  accepted: string | null
}

function releasesByTicker(releases: readonly ReleaseDay[]): Map<string, Release[]> {
  const by = new Map<string, Map<string, string | null>>()
  for (const r of releases) {
    const date = r.date.slice(0, 10)
    const times = by.get(r.ticker) ?? new Map<string, string | null>()
    const held = times.get(date)
    const accepted = r.accepted ?? null
    times.set(date, held && accepted ? (accepted < held ? accepted : held) : (held ?? accepted))
    by.set(r.ticker, times)
  }
  return new Map(
    [...by].map(([ticker, times]) => [
      ticker,
      [...times]
        .map(([date, accepted]) => ({ date, accepted }))
        .sort((a, b) => (a.date < b.date ? -1 : 1)),
    ]),
  )
}

/** The event's date: the release day, or with `timed` the session that first trades it (null without a time). */
const eventDate = (release: Release, timed: boolean): string | null =>
  timed ? (release.accepted ? reactionSession(release.accepted) : null) : release.date

const byDay = (a: TickerEvent, b: TickerEvent) =>
  a.date === b.date ? a.ticker.localeCompare(b.ticker) : a.date < b.date ? -1 : 1

export function releaseSurprises(
  settled: readonly SettledGuidance[],
  releases: readonly ReleaseDay[],
  timed = false,
): TickerEvent[] {
  const releaseDays = releasesByTicker(releases)

  // A figure restated by a later filing settles once, at the first.
  const first = new Map<string, SettledGuidance>()
  for (const g of settled) {
    const prev = first.get(g.guidance_id)
    if (!prev || g.filed < prev.filed) first.set(g.guidance_id, g)
  }

  // The newest guidance for the shortest period, per company and release.
  const chosen = new Map<string, SettledGuidance & { release: Release }>()
  for (const g of first.values()) {
    const end = g.period_end.slice(0, 10)
    const release = releaseDays.get(g.ticker)?.find((d) => d.date > end)
    if (!release || release.date > g.filed.slice(0, 10)) continue
    if (release.date > addDays(end, RELEASE_WITHIN_DAYS)) continue
    // Guidance given with the results, or after them, forecast nothing.
    if (g.guided.slice(0, 10) >= release.date) continue
    const key = `${g.ticker}|${release.date}`
    const prev = chosen.get(key)
    const span = days(g.period_start, g.period_end)
    const prevSpan = prev ? days(prev.period_start, prev.period_end) : Infinity
    if (!prev || span < prevSpan || (span === prevSpan && g.guided > prev.guided)) {
      chosen.set(key, { ...g, release })
    }
  }

  const byTicker = new Map<string, (SettledGuidance & { release: Release })[]>()
  for (const g of chosen.values()) byTicker.set(g.ticker, [...(byTicker.get(g.ticker) ?? []), g])
  const events: TickerEvent[] = []
  for (const [ticker, list] of byTicker) {
    const prior: number[] = []
    for (const g of list.sort((a, b) => (a.release.date < b.release.date ? -1 : 1))) {
      const date = eventDate(g.release, timed)
      if (prior.length >= MIN_PRIOR && date) {
        events.push({ date, ticker, value: g.error_share - median(prior) })
      }
      // An untimed release still counts toward the company's usual error.
      prior.push(g.error_share)
    }
  }
  return events.sort(byDay)
}

/** The change in a guided midpoint: a share of the old one for dollars, points over 100 for a percentage. */
function revision(unit: string, from: number, to: number): number | null {
  if (unit !== 'USD') return (to - from) / 100
  if (from <= 0) return null
  const change = (to - from) / from
  return Math.abs(change) > MAX_REVISION ? null : change
}

export function guidanceRevisions(
  figures: readonly GuidedFigure[],
  releases: readonly ReleaseDay[],
  timed = true,
): TickerEvent[] {
  const releaseDays = releasesByTicker(releases)

  // One midpoint per company, period, unit and call: a range over an about.
  const stated = new Map<string, GuidedFigure>()
  for (const f of figures) {
    if (f.bound !== 'range' && f.bound !== 'about') continue
    const key = [f.ticker, f.period_start, f.period_end, f.unit, f.guided.slice(0, 10)].join('|')
    const held = stated.get(key)
    if (!held || (held.bound !== 'range' && f.bound === 'range')) stated.set(key, f)
  }
  const series = new Map<string, GuidedFigure[]>()
  for (const f of stated.values()) {
    const key = [f.ticker, f.period_start, f.period_end, f.unit].join('|')
    series.set(key, [...(series.get(key) ?? []), f])
  }

  // The longest period revised on each call: the fiscal year over a quarter.
  const chosen = new Map<string, { ticker: string; guided: string; span: number; value: number }>()
  for (const list of series.values()) {
    list.sort((a, b) => (a.guided < b.guided ? -1 : 1))
    for (let i = 1; i < list.length; i++) {
      const cur = list[i]!
      const prev = list[i - 1]!
      const value = revision(cur.unit, (prev.low + prev.high) / 2, (cur.low + cur.high) / 2)
      if (value === null || value === 0) continue
      const guided = cur.guided.slice(0, 10)
      const key = `${cur.ticker}|${guided}`
      const span = days(cur.period_start, cur.period_end)
      const held = chosen.get(key)
      if (!held || span > held.span) chosen.set(key, { ticker: cur.ticker, guided, span, value })
    }
  }

  const events: TickerEvent[] = []
  for (const c of chosen.values()) {
    // The earnings filing the call went with: filed that day, or the evening before.
    const release = releaseDays
      .get(c.ticker)
      ?.findLast((r) => r.date <= c.guided && r.date >= addDays(c.guided, -1))
    const date = release ? eventDate(release, timed) : null
    if (date) events.push({ date, ticker: c.ticker, value: c.value })
  }
  return events.sort(byDay)
}
