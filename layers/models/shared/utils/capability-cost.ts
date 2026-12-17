// What a score costs: each Epoch-scored model that /api/capability joins to a price row
// (price_key), at that row's list price, and the front through them. A model is on the
// front when it outscores every model at or under its price. Price is one number per
// model: three parts input to one part output, the blend the theses use for a flagship
// (layers/theses/server/theses/compute.ts).
//
// The price is today's, or the last one listed for a model since removed. The archive
// rebuild of the catalog (/api/prices?as_of=) misses labs and months before our first check,
// so the front "a year earlier" is the models released by then at those same prices, and
// the chart says so.

import type { LabId } from '../../../core/shared/types/common'
import type { CapabilityRow } from '../types/capability'

/** The fields of a /api/prices row the chart reads. The page trims the catalog to these. */
export interface CostPrice {
  entity_key: string
  input_per_mtok: number | null
  output_per_mtok: number | null
  removed: boolean
  source_url: string
  fetched_at: string
}

/** One scored model with its list price. */
export interface CostPoint {
  model: string
  lab: LabId
  released: string
  eci: number
  /** The low end of Epoch's credible interval; null for an anchor model, whose score is fixed. */
  ci_low: number | null
  input: number
  output: number
  blended: number
  /** The lab no longer lists it: the price is the last one listed. */
  delisted: boolean
  price_key: string
  source_url: string
  fetched_at: string
}

export const COST_BLEND = { input: 3, output: 1 } as const

/** Fewer priced models than this and the chart is left out. */
export const COST_MIN_MODELS = 10

export const blendedPrice = (input: number, output: number): number =>
  (input * COST_BLEND.input + output * COST_BLEND.output) / (COST_BLEND.input + COST_BLEND.output)

/** Every model whose price row lists an input and an output price, cheapest first. */
export function costPoints(
  rows: readonly CapabilityRow[],
  prices: readonly CostPrice[],
): CostPoint[] {
  const byKey = new Map(prices.map((p) => [p.entity_key, p]))
  return rows
    .flatMap((r): CostPoint[] => {
      const p = r.price_key ? byKey.get(r.price_key) : undefined
      if (!p || p.input_per_mtok === null || p.output_per_mtok === null) return []
      return [
        {
          model: r.model,
          lab: r.lab,
          released: r.released,
          eci: r.eci,
          ci_low: r.ci_low,
          input: p.input_per_mtok,
          output: p.output_per_mtok,
          blended: blendedPrice(p.input_per_mtok, p.output_per_mtok),
          delisted: p.removed,
          price_key: p.entity_key,
          source_url: p.source_url,
          fetched_at: p.fetched_at,
        },
      ]
    })
    .sort((a, b) => a.blended - b.blended || b.eci - a.eci)
}

/** The models that outscore every model at or under their price, cheapest first. */
export function costFront(points: readonly CostPoint[]): CostPoint[] {
  const sorted = [...points].sort((a, b) => a.blended - b.blended || b.eci - a.eci)
  const front: CostPoint[] = []
  for (const p of sorted) {
    const best = front.at(-1)
    if (!best || p.eci > best.eci) front.push(p)
  }
  return front
}

/** The same day a year earlier; 28 February for a leap day. */
export function yearBefore(day: string): string {
  const year = Number(day.slice(0, 4)) - 1
  const rest = day.slice(4, 10)
  return `${year}${rest === '-02-29' ? '-02-28' : rest}`
}

export interface CostFronts {
  /** The day a year before `today`. */
  cutoff: string
  /** Among the models a lab lists today. */
  now: CostPoint[]
  /** Among the models released by the cutoff, listed since or not. */
  then: CostPoint[]
}

export function costFronts(points: readonly CostPoint[], today: string): CostFronts {
  const cutoff = yearBefore(today)
  return {
    cutoff,
    now: costFront(points.filter((p) => !p.delisted)),
    then: costFront(points.filter((p) => p.released <= cutoff)),
  }
}

/**
 * The page's one sentence: the best-scoring priced model released by the cutoff, and the
 * cheapest model listed today whose whole credible interval sits above that score (the
 * rule the capability table calls ahead). null when no model is that old, or none clears it.
 */
export function costLead(
  points: readonly CostPoint[],
  cutoff: string,
): { then: CostPoint; now: CostPoint } | null {
  const then = points
    .filter((p) => p.released <= cutoff)
    .reduce<CostPoint | null>((best, p) => (!best || p.eci > best.eci ? p : best), null)
  if (!then) return null
  // Cheapest first already.
  const now = points.find(
    (p) => !p.delisted && p.released > cutoff && (p.ci_low ?? p.eci) > then.eci,
  )
  return now ? { then, now } : null
}
