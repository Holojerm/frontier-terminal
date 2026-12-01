// Guidance surprises dated at the earnings release. Pure, so tests drive it
// with made-up filings.
//
// guidance_resolutions dates each settled figure at the 10-Q or 10-K that
// printed it, which trails the release by a day to two weeks. The release is
// the earnings 8-K (item 2.02) the company filed after the period ended
// (call_documents, kind exhibit), and that is the day the figure was public.
//
// One event a company a release: the newest guidance given before it for the
// shortest period it settles (the quarter over the fiscal year). Its value is
// the error against the guided midpoint less the median of that company's
// earlier errors. Companies guide low and the market expects the usual beat,
// so only a beat larger than usual is news. A company's first releases, before
// it has MIN_PRIOR earlier errors, give no event.

import { addDays } from './market'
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
}

/** Earlier errors a company needs before its usual error is a number. */
export const MIN_PRIOR = 4

/** A release later than this after the period's end is some other filing. */
const RELEASE_WITHIN_DAYS = 100

function median(values: readonly number[]): number {
  const s = [...values].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2
}

const days = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

export function releaseSurprises(
  settled: readonly SettledGuidance[],
  releases: readonly ReleaseDay[],
): TickerEvent[] {
  const releaseDays = new Map<string, string[]>()
  for (const r of releases) {
    const date = r.date.slice(0, 10)
    releaseDays.set(r.ticker, [...(releaseDays.get(r.ticker) ?? []), date])
  }
  for (const list of releaseDays.values()) list.sort()

  // A figure restated by a later filing settles once, at the first.
  const first = new Map<string, SettledGuidance>()
  for (const g of settled) {
    const prev = first.get(g.guidance_id)
    if (!prev || g.filed < prev.filed) first.set(g.guidance_id, g)
  }

  // The newest guidance for the shortest period, per company and release.
  const chosen = new Map<string, SettledGuidance & { release: string }>()
  for (const g of first.values()) {
    const end = g.period_end.slice(0, 10)
    const release = releaseDays.get(g.ticker)?.find((d) => d > end)
    if (!release || release > g.filed.slice(0, 10)) continue
    if (release > addDays(end, RELEASE_WITHIN_DAYS)) continue
    // Guidance given with the results, or after them, forecast nothing.
    if (g.guided.slice(0, 10) >= release) continue
    const key = `${g.ticker}|${release}`
    const prev = chosen.get(key)
    const span = days(g.period_start, g.period_end)
    const prevSpan = prev ? days(prev.period_start, prev.period_end) : Infinity
    if (!prev || span < prevSpan || (span === prevSpan && g.guided > prev.guided)) {
      chosen.set(key, { ...g, release })
    }
  }

  const byTicker = new Map<string, (SettledGuidance & { release: string })[]>()
  for (const g of chosen.values()) byTicker.set(g.ticker, [...(byTicker.get(g.ticker) ?? []), g])
  const events: TickerEvent[] = []
  for (const [ticker, list] of byTicker) {
    const prior: number[] = []
    for (const g of list.sort((a, b) => (a.release < b.release ? -1 : 1))) {
      if (prior.length >= MIN_PRIOR) {
        events.push({ date: g.release, ticker, value: g.error_share - median(prior) })
      }
      prior.push(g.error_share)
    }
  }
  return events.sort((a, b) =>
    a.date === b.date ? a.ticker.localeCompare(b.ticker) : a.date < b.date ? -1 : 1,
  )
}
