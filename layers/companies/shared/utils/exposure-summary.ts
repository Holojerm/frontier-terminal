// The comparison /exposure leads with: each filer's newest quarter of capex and its backlog,
// each against the same date a year before, and the five together.

import type { ExposurePoint, ExposureSeries, ExposureTicker } from './terminal-exposure'

/** The one capex and one backlog line per filer the comparison reads: the filer's own total. */
export const EXPOSURE_HEADLINE: Readonly<
  Record<ExposureTicker, { capex: string; rpo: string | null }>
> = {
  MSFT: { capex: 'msft-capex', rpo: 'msft-rpo' },
  GOOGL: { capex: 'googl-capex', rpo: 'googl-rpo' },
  AMZN: { capex: 'amzn-capex', rpo: 'amzn-rpo' },
  META: { capex: 'meta-capex', rpo: null },
  ORCL: { capex: 'orcl-capex', rpo: 'orcl-rpo' },
}

/** The five filers in the order every page lists them. */
export const EXPOSURE_ORDER: readonly ExposureTicker[] = ['MSFT', 'GOOGL', 'AMZN', 'META', 'ORCL']

export interface ExposureFigure {
  point: ExposurePoint
  /** The same date a year before, when the series has it. */
  prior: ExposurePoint | null
}

export interface ExposureSummaryRow {
  ticker: ExposureTicker
  filer: string
  capex: ExposureFigure | null
  rpo: ExposureFigure | null
}

const DAY_MS = 86_400_000
const dayOf = (iso: string) => Date.parse(`${iso}T00:00:00Z`)

/** The series' newest quarter (or balance), and the one ending a year before it, give or take a week. */
export function newestWithPrior(series: ExposureSeries | undefined): ExposureFigure | null {
  const points = (series?.points ?? []).filter((p) => p.months === null || p.months === 3)
  const point = points.at(-1)
  if (!point) return null
  const target = dayOf(point.end) - 365 * DAY_MS
  const prior = points.find((p) => Math.abs(dayOf(p.end) - target) <= 7 * DAY_MS) ?? null
  return { point, prior }
}

export function exposureSummary(
  series: readonly ExposureSeries[],
  order: readonly ExposureTicker[],
): ExposureSummaryRow[] {
  const byId = new Map(series.map((s) => [s.id, s]))
  return order.flatMap((ticker) => {
    const ids = EXPOSURE_HEADLINE[ticker]
    const capex = byId.get(ids.capex)
    const rpo = ids.rpo ? byId.get(ids.rpo) : undefined
    if (!capex && !rpo) return []
    return [
      {
        ticker,
        filer: (capex ?? rpo)!.filer,
        capex: newestWithPrior(capex),
        rpo: newestWithPrior(rpo),
      },
    ]
  })
}

/** The change on a year before, as a fraction; null without both. */
export const yearChange = (f: ExposureFigure | null): number | null =>
  f?.prior && f.prior.value !== 0 ? f.point.value / f.prior.value - 1 : null

/**
 * The filers' figures added up, and the change over the filers that have both dates.
 * Each filer's newest quarter, so Oracle's (to August) sits with the rest's (to September).
 */
export function exposureTotal(figures: readonly (ExposureFigure | null)[]): {
  value: number
  change: number | null
} | null {
  const have = figures.filter((f): f is ExposureFigure => f !== null)
  if (!have.length) return null
  const both = have.filter((f) => f.prior !== null)
  const prior = both.reduce((n, f) => n + f.prior!.value, 0)
  const now = both.reduce((n, f) => n + f.point.value, 0)
  return {
    value: have.reduce((n, f) => n + f.point.value, 0),
    change: both.length === have.length && prior !== 0 ? now / prior - 1 : null,
  }
}

/** The last day of the calendar quarter a date falls in: Oracle's quarter to Aug 31 → Sep 30. */
export function calendarQuarterEnd(iso: string): string {
  const year = Number(iso.slice(0, 4))
  const month = Math.ceil(Number(iso.slice(5, 7)) / 3) * 3
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return `${year}-${String(month).padStart(2, '0')}-${last}`
}

export interface CapexQuarter {
  /** The calendar quarter's last day. */
  end: string
  /** Each filer's own quarter that falls in it, in filer order. */
  filers: { ticker: ExposureTicker; filer: string; point: ExposurePoint }[]
  value: number
}

/**
 * Capex added up by calendar quarter, over the quarters every filer has filed. Each filer's
 * fiscal quarter counts in the calendar quarter it ends in, so Oracle's quarter to Aug 31
 * sits with the others' to Sep 30. The one rule the home card and /exposure share.
 */
export function capexQuarters(
  series: readonly ExposureSeries[],
  order: readonly ExposureTicker[] = EXPOSURE_ORDER,
): CapexQuarter[] {
  const byId = new Map(series.map((s) => [s.id, s]))
  const lines = order.flatMap((t) => {
    const s = byId.get(EXPOSURE_HEADLINE[t].capex)
    return s ? [s] : []
  })
  if (!lines.length) return []
  const byEnd = new Map<string, CapexQuarter['filers']>()
  for (const s of lines) {
    for (const point of s.points) {
      if (point.months !== 3) continue
      const end = calendarQuarterEnd(point.end)
      const have = byEnd.get(end) ?? []
      if (have.some((f) => f.ticker === s.ticker)) continue
      byEnd.set(end, [...have, { ticker: s.ticker, filer: s.filer, point }])
    }
  }
  return [...byEnd]
    .filter(([, filers]) => filers.length === lines.length)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([end, filers]) => ({
      end,
      filers: filers.toSorted((a, b) => order.indexOf(a.ticker) - order.indexOf(b.ticker)),
      value: filers.reduce((n, f) => n + f.point.value, 0),
    }))
}

/** The newest quarter every filer has filed, against the same quarter a year before. */
export function capexHeadline(
  series: readonly ExposureSeries[],
  order: readonly ExposureTicker[] = EXPOSURE_ORDER,
): { quarter: CapexQuarter; prior: CapexQuarter | null; change: number | null } | null {
  const quarters = capexQuarters(series, order)
  const quarter = quarters.at(-1)
  if (!quarter) return null
  const yearBefore = `${Number(quarter.end.slice(0, 4)) - 1}${quarter.end.slice(4, 7)}`
  const prior = quarters.find((q) => q.end.startsWith(yearBefore)) ?? null
  return {
    quarter,
    prior,
    change: prior && prior.value !== 0 ? quarter.value / prior.value - 1 : null,
  }
}
