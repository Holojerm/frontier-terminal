// A deal's spread by maturity, for the curve chart on /credit: where the market priced each
// of its tranches the day the deal priced. Set beside the company's deals before it, a move
// shows across every maturity instead of at the one tenor a table column reads.

import type { CreditDeal, CreditIssuerView } from '../types/credit'

export interface CurvePoint {
  /** Years to maturity at issue. */
  tenor: number
  /** Basis points over Treasuries. */
  spread: number
  /** The tranche as its filing names it. */
  label: string
  /** No term sheet: the coupon less the Treasury yield. */
  derived: boolean
}

export interface DealCurve {
  offering_id: string
  trade_date: string
  points: CurvePoint[]
  source_url: string
  fetched_at: string
}

/** The deals one chart draws: one per ink of a line chart (DESIGN.md › Charts). */
export const CURVE_DEALS = 3

/**
 * The deal's US dollar tranches that state a spread over Treasuries, shortest first. A
 * floating-rate note has none, and another currency's is over another benchmark.
 */
export function dealCurve(d: CreditDeal): CurvePoint[] {
  return d.tranches
    .flatMap((t) =>
      t.currency === 'USD' && t.spread_bp !== null
        ? [
            {
              tenor: t.tenor_years,
              spread: t.spread_bp,
              label: t.label,
              derived: t.spread_basis === 'derived',
            },
          ]
        : [],
    )
    .sort((a, b) => a.tenor - b.tenor)
}

/**
 * The company's newest CURVE_DEALS deals that priced two or more maturities, newest first.
 * Empty when it has fewer than two: one curve has nothing to be read against.
 */
export function issuerCurves(i: CreditIssuerView): DealCurve[] {
  const curves = i.deals
    .map((d) => ({
      offering_id: d.offering_id,
      trade_date: d.trade_date,
      points: dealCurve(d),
      source_url: d.source_url,
      fetched_at: d.fetched_at,
    }))
    .filter((c) => c.points.length >= 2)
    .sort((a, b) => b.trade_date.localeCompare(a.trade_date))
  return curves.length >= 2 ? curves.slice(0, CURVE_DEALS) : []
}

const AXIS_ENDS = [10, 20, 30, 40, 50, 100]

/**
 * Where the maturity axis ends: the first round maturity at or past the longest tranche. A
 * 30-year note settles a few days after it prices, so its tenor reads 30.03.
 */
export function curveAxisMax(longest: number): number {
  return AXIS_ENDS.find((end) => end >= longest - 0.1) ?? Math.ceil(longest / 50) * 50
}
