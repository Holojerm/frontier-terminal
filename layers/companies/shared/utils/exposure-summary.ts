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
