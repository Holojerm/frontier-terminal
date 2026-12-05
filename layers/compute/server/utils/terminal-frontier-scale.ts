// Frontier-scale capacity against one GPU rented on demand. Nobody lists a price
// for tens of thousands of GPUs on one network for years, so the frontier side
// is read two ways: contracts whose parties disclosed a value, a capacity and a
// term (hand-read, layers/compute/server/curated/frontier-contracts.json), and
// CoreWeave's filed revenue per megawatt. Everything is put in USD per
// H100-equivalent hour, the unit Epoch AI rates chips and sites in, so a GB300
// contract, a megawatt and an H100 rental can sit in one column. A contract that
// names a mix of chips or a term of "three or four years" gives a range, never a
// midpoint. Pure; the query (layers/terminal/server/utils/terminal-utilization-query.ts)
// feeds it and layers/compute/test/frontier-scale.test.ts drives it.

import { z } from 'zod'

import type { Bounds, FrontierContractRow, UtilizationData } from '../../shared/utils/compute-views'

import frontierContractsJson from '../curated/frontier-contracts.json'

import { h100eOf, quarterHours } from './terminal-utilization'

const HOURS_PER_YEAR = 8766
const HOURS_PER_MONTH = HOURS_PER_YEAR / 12

export const FRONTIER_METHOD =
  'Every figure is USD per H100-equivalent hour, using Epoch AI’s rating of each chip. ' +
  'On demand: today’s median list price across the provider pages we read, divided by the chip’s rating. ' +
  'A contract: its disclosed value spread evenly over its term, divided by the H100-equivalents it covers: its GPUs at Epoch’s rating where it gives a count, otherwise its megawatts at Epoch’s average H100-equivalents per MW across the sites it tracks. A mix of chips, or a term given as a range, gives a range. ' +
  'CoreWeave: filed revenue per average active MW in a quarter, divided by the H100-equivalents in a MW and the quarter’s hours. ' +
  'Against on demand compares a contract with the on-demand median in the week it was announced, for the chip it names, or as a range across H100 and B200 otherwise.'

export const FRONTIER_CAVEAT =
  'A contract’s headline value is not a price per hour. It can include power, networking, storage and services, “up to” figures depend on delivery, and capacity arrives in tranches, so early years run on less than the full amount. ' +
  'Where a contract gives megawatts, Epoch’s site average stands in for the chips, and newer chips fit more H100-equivalents into a megawatt than that average. Some contracts state IT load and some don’t say. ' +
  'CoreWeave’s revenue mixes contract vintages and chip generations and counts idle capacity at zero. ' +
  'A ratio under 1 means the contract rate is below the on-demand list price, which multi-year commitments usually are. What matters is how the ratio moves from one contract to the next.'

const contractRow = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  buyer: z.string().min(1),
  seller: z.string().min(1),
  /** The day the deal was made public, which can precede the filing quoted. */
  announced: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  value_usd: z.number().positive(),
  value_kind: z.enum(['fixed', 'up_to', 'at_least', 'per_month']),
  capacity_mw: z.number().positive().nullable(),
  gpus: z.number().int().positive().nullable(),
  /** The chip, or chips separated by commas when the source names a mix. */
  gpu_model: z.string().min(1).nullable(),
  term_years: z.number().positive().nullable(),
  /** The longer end when the source gives the term as a range. */
  term_years_max: z.number().positive().nullable(),
  term_text: z.string().min(1).nullable(),
  source_url: z.url(),
  source_title: z.string().min(1),
  publisher: z.string().min(1),
  quotes: z.array(z.string().min(1)).min(1),
  /** Where a figure the main source lacks was read, quoted in `quotes` with the page in brackets. */
  other_source_urls: z.array(z.url()),
  note: z.string().min(1).nullable(),
  fetched_at: z.iso.datetime(),
})

/** The hand-read contracts (layers/compute/server/curated/frontier-contracts.json). */
export const curatedFrontierContracts = z.object({ contracts: z.array(contractRow) })
export type CuratedFrontierContract = z.infer<typeof contractRow>

export const frontierContracts = (): CuratedFrontierContract[] =>
  curatedFrontierContracts.parse(frontierContractsJson).contracts

export interface OnDemandPoint {
  gpu: string
  /** USD per GPU-hour. */
  median: number
  providers: number
}

/** The on-demand medians in force on a date, and whether they come from our own reads or the Internet Archive's copies. */
export type OnDemandAt = (
  date: string,
) => { date: string; basis: 'live' | 'archived'; medians: OnDemandPoint[] } | null

const bounds = (values: readonly number[]): Bounds | null =>
  values.length ? { low: Math.min(...values), high: Math.max(...values) } : null

const chipsOf = (model: string | null): string[] =>
  model
    ? model
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean)
    : []

/** Pure: a contract's H100-equivalents, from its GPUs where every chip it names is rated, else from its power. */
export function contractH100e(
  c: Pick<CuratedFrontierContract, 'gpus' | 'gpu_model' | 'capacity_mw'>,
  ratings: ReadonlyMap<string, number>,
  h100ePerMw: number,
): FrontierContractRow['h100e'] {
  const chips = chipsOf(c.gpu_model)
  const rated = chips.map((chip) => h100eOf(chip, ratings))
  if (c.gpus && chips.length && rated.every((r) => r !== null)) {
    const r = bounds(rated as number[])!
    return { low: c.gpus * r.low, high: c.gpus * r.high, basis: 'gpus' }
  }
  if (c.capacity_mw && h100ePerMw > 0) {
    const v = c.capacity_mw * h100ePerMw
    return { low: v, high: v, basis: 'mw' }
  }
  return null
}

/** The priced GPU a chip is compared with: a GB200 rack with the B200, an H200 with the H100. */
function chipFamily(chip: string): string | null {
  if (/\bG?B[23]00\b/i.test(chip)) return 'B200'
  if (/\bH[12]00\b/i.test(chip)) return 'H100'
  return null
}

/** Pure: on-demand medians per H100e-hour, for the families the contract's chips belong to, else every priced GPU. */
export function perH100e(
  medians: readonly OnDemandPoint[],
  ratings: ReadonlyMap<string, number>,
  model: string | null,
): number[] {
  const rated = medians.flatMap((m) => {
    const h100e = h100eOf(m.gpu, ratings)
    return h100e ? [{ gpu: m.gpu, rate: m.median / h100e }] : []
  })
  const families = chipsOf(model).map(chipFamily)
  const named =
    families.length && families.every((f) => f !== null)
      ? rated.filter((r) => families.includes(r.gpu))
      : []
  return (named.length ? named : rated).map((r) => r.rate)
}

/** Pure: the value per H100e-hour, the low end at the most H100e and the longest term. */
export function contractRate(
  c: Pick<CuratedFrontierContract, 'value_usd' | 'value_kind' | 'term_years' | 'term_years_max'>,
  h100e: NonNullable<FrontierContractRow['h100e']>,
): Bounds | null {
  if (c.value_kind === 'per_month') {
    return {
      low: c.value_usd / (h100e.high * HOURS_PER_MONTH),
      high: c.value_usd / (h100e.low * HOURS_PER_MONTH),
    }
  }
  if (!c.term_years) return null
  const longest = c.term_years_max ?? c.term_years
  return {
    low: c.value_usd / (h100e.high * longest * HOURS_PER_YEAR),
    high: c.value_usd / (h100e.low * c.term_years * HOURS_PER_YEAR),
  }
}

export function frontierScale(input: {
  contracts: readonly CuratedFrontierContract[]
  ratings: ReadonlyMap<string, number>
  h100ePerMw: number
  onDemandNow: readonly OnDemandPoint[]
  onDemandAt: OnDemandAt
  coreweave: NonNullable<UtilizationData['coreweave']>['quarters']
}): Omit<NonNullable<UtilizationData['frontier_scale']>, 'sources' | 'method' | 'caveat'> {
  const { ratings, h100ePerMw } = input

  const on_demand = input.onDemandNow.flatMap((m) => {
    const h100e = h100eOf(m.gpu, ratings)
    return h100e
      ? [
          {
            gpu: m.gpu,
            usd_per_gpu_hour: m.median,
            providers: m.providers,
            h100e,
            usd_per_h100e_hour: m.median / h100e,
          },
        ]
      : []
  })

  const coreweave = input.coreweave.flatMap((q) =>
    q.revenue_per_mw !== null && h100ePerMw > 0
      ? [
          {
            quarter: q.quarter,
            period_end: q.period_end,
            usd_per_h100e_hour: q.revenue_per_mw / (h100ePerMw * quarterHours(q.period_end)),
          },
        ]
      : [],
  )

  const contracts = input.contracts
    .map((c): FrontierContractRow => {
      const h100e = contractH100e(c, ratings, h100ePerMw)
      const rate = h100e ? contractRate(c, h100e) : null
      const missing = !h100e
        ? 'The source states neither a power figure nor a GPU count we can rate.'
        : !rate
          ? 'The source states no term.'
          : null
      const then = input.onDemandAt(c.announced)
      const thenRates = then ? bounds(perH100e(then.medians, ratings, c.gpu_model)) : null
      return {
        ...c,
        h100e,
        usd_per_h100e_hour: rate,
        missing,
        on_demand_then:
          then && thenRates
            ? { date: then.date, basis: then.basis, usd_per_h100e_hour: thenRates }
            : null,
        against_on_demand:
          rate && thenRates
            ? { low: rate.low / thenRates.high, high: rate.high / thenRates.low }
            : null,
      }
    })
    .toSorted((a, b) => (a.announced < b.announced ? 1 : a.announced > b.announced ? -1 : 0))

  return { on_demand, coreweave, contracts, h100e_per_mw: h100ePerMw }
}
