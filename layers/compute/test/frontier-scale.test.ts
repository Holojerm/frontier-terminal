import { describe, expect, it } from 'vitest'

import contractsJson from '../server/curated/frontier-contracts.json'
import {
  contractH100e,
  contractRate,
  curatedFrontierContracts,
  frontierScale,
  perH100e,
  type CuratedFrontierContract,
  type OnDemandAt,
} from '../server/utils/terminal-frontier-scale'

const ratings = new Map([
  ['H100', 1],
  ['H200', 1],
  ['B200', 2.5],
  ['B300', 2.5],
  ['Trainium3', 1.25],
])

const contract = (over: Partial<CuratedFrontierContract> = {}): CuratedFrontierContract => ({
  id: 'lab-cloud-2026-01',
  buyer: 'Lab',
  seller: 'Cloud',
  announced: '2026-01-15',
  value_usd: 8_766_000_000,
  value_kind: 'fixed',
  capacity_mw: null,
  gpus: 100_000,
  gpu_model: 'GB300',
  term_years: 4,
  term_years_max: null,
  term_text: 'four years',
  source_url: 'https://example.com/release',
  source_title: 'Release',
  publisher: 'Cloud',
  quotes: ['A quote.'],
  other_source_urls: [],
  note: null,
  fetched_at: '2026-12-05T00:00:00.000Z',
  ...over,
})

const onDemand = [
  { gpu: 'H100', median: 4, providers: 9 },
  { gpu: 'B200', median: 7.5, providers: 6 },
]
const at: OnDemandAt = (date) => ({ date, basis: 'archived', medians: onDemand })

describe('frontier-contracts.json', () => {
  const { contracts } = curatedFrontierContracts.parse(contractsJson)

  it('parses, with unique ids', () => {
    expect(new Set(contracts.map((c) => c.id)).size).toBe(contracts.length)
  })

  it('quotes every figure it states', () => {
    const digits = (n: number) => String(n).replace(/0{3,}$/, '')
    for (const c of contracts) {
      const text = c.quotes.join(' ').replaceAll(',', '')
      if (c.gpus) expect(text, c.id).toContain(String(c.gpus))
      if (c.capacity_mw) {
        const gw = c.capacity_mw / 1000
        expect(
          [
            `${c.capacity_mw}MW`,
            `${c.capacity_mw} MW`,
            `${gw} gigawatt`,
            `${gw}GW`,
            `${gw} GW`,
          ].some((s) => text.includes(s)) ||
            (gw === 1 && text.includes('one gigawatt')),
          c.id,
        ).toBe(true)
      }
      expect(text, c.id).toContain(digits(c.value_usd / 1e9).replace(/\.0$/, ''))
    }
  })
})

describe('contractH100e', () => {
  it('counts GPUs at the rating of the chip a rack system names', () => {
    expect(contractH100e(contract(), ratings, 400)).toEqual({
      low: 250_000,
      high: 250_000,
      basis: 'gpus',
    })
  })

  it('gives a range for a named mix of chips', () => {
    expect(contractH100e(contract({ gpu_model: 'H100, GB200' }), ratings, 400)).toEqual({
      low: 100_000,
      high: 250_000,
      basis: 'gpus',
    })
  })

  it('falls back to megawatts when any named chip is unrated, or none is named', () => {
    expect(
      contractH100e(contract({ gpus: null, gpu_model: null, capacity_mw: 1000 }), ratings, 400),
    ).toEqual({ low: 400_000, high: 400_000, basis: 'mw' })
    expect(
      contractH100e(contract({ gpu_model: 'Trainium3, Trainium4', capacity_mw: 10 }), ratings, 400),
    ).toEqual({ low: 4000, high: 4000, basis: 'mw' })
  })

  it('is null with neither', () => {
    expect(contractH100e(contract({ gpus: null, capacity_mw: null }), ratings, 400)).toBeNull()
  })
})

describe('contractRate', () => {
  const h100e = { low: 1000, high: 1000, basis: 'gpus' as const }

  it('spreads a term range: the low end over the longer term', () => {
    expect(
      contractRate(
        { value_usd: 8766 * 1000 * 12, value_kind: 'fixed', term_years: 3, term_years_max: 4 },
        h100e,
      ),
    ).toEqual({ low: 3, high: 4 })
  })

  it('reads a monthly fee over a month, whatever the term', () => {
    expect(
      contractRate(
        {
          value_usd: 730.5 * 2000,
          value_kind: 'per_month',
          term_years: null,
          term_years_max: null,
        },
        { low: 1000, high: 2000, basis: 'gpus' },
      ),
    ).toEqual({ low: 1, high: 2 })
  })

  it('is null with no term', () => {
    expect(
      contractRate(
        { value_usd: 1, value_kind: 'fixed', term_years: null, term_years_max: null },
        h100e,
      ),
    ).toBeNull()
  })
})

describe('perH100e', () => {
  it('compares a named Blackwell chip with the B200 alone', () => {
    expect(perH100e(onDemand, ratings, 'GB300')).toEqual([3])
  })

  it('compares an H200 with the H100, and a mix with both', () => {
    expect(perH100e(onDemand, ratings, 'H200')).toEqual([4])
    expect(perH100e(onDemand, ratings, 'H100, GB200')).toEqual([4, 3])
  })

  it('takes every priced GPU when the chip is unnamed or not one we price', () => {
    expect(perH100e(onDemand, ratings, null)).toEqual([4, 3])
    expect(perH100e(onDemand, ratings, 'Trainium3')).toEqual([4, 3])
    expect(perH100e(onDemand, ratings, 'GB300, Trainium3')).toEqual([4, 3])
  })
})

describe('frontierScale', () => {
  const run = (contracts: CuratedFrontierContract[], onDemandAt: OnDemandAt = at) =>
    frontierScale({
      contracts,
      ratings,
      h100ePerMw: 400,
      onDemandNow: onDemand,
      onDemandAt,
      coreweave: [
        {
          quarter: 'Q2 2026',
          period_end: '2026-06-30',
          revenue_usd: 1,
          active_mw: 1,
          qualifier: null,
          revenue_per_mw: null,
        },
        {
          quarter: 'Q3 2026',
          period_end: '2026-09-30',
          revenue_usd: 1,
          active_mw: 1,
          qualifier: null,
          revenue_per_mw: 400 * 2208 * 1.5,
        },
      ],
    })

  it('spreads the value over the term and the H100e, and compares it with on demand then', () => {
    const [row] = run([contract()]).contracts
    // $8.766B over 250,000 H100e for 4 × 8,766 hours.
    expect(row!.usd_per_h100e_hour!.low).toBeCloseTo(1, 10)
    expect(row!.usd_per_h100e_hour!.high).toBeCloseTo(1, 10)
    expect(row!.against_on_demand!.low).toBeCloseTo(1 / 3, 10)
    expect(row!.on_demand_then).toEqual({
      date: '2026-01-15',
      basis: 'archived',
      usd_per_h100e_hour: { low: 3, high: 3 },
    })
    expect(row!.missing).toBeNull()
  })

  it('gives a range against on demand when the contract names no chip', () => {
    const [row] = run([contract({ gpus: null, gpu_model: null, capacity_mw: 625 })]).contracts
    expect(row!.h100e).toEqual({ low: 250_000, high: 250_000, basis: 'mw' })
    expect(row!.against_on_demand!.low).toBeCloseTo(1 / 4, 10)
    expect(row!.against_on_demand!.high).toBeCloseTo(1 / 3, 10)
  })

  it('states why a row has no rate', () => {
    const [noTerm] = run([contract({ term_years: null })]).contracts
    expect(noTerm!.usd_per_h100e_hour).toBeNull()
    expect(noTerm!.missing).toMatch(/no term/)
    const [noCapacity] = run([contract({ gpus: null, capacity_mw: null })]).contracts
    expect(noCapacity!.missing).toMatch(/neither/)
    expect(noCapacity!.against_on_demand).toBeNull()
  })

  it('leaves the comparison out when no on-demand price is held for that week', () => {
    const [row] = run([contract()], () => null).contracts
    expect(row!.usd_per_h100e_hour).not.toBeNull()
    expect(row!.on_demand_then).toBeNull()
    expect(row!.against_on_demand).toBeNull()
  })

  it('lists contracts newest first', () => {
    const ids = run([
      contract({ id: 'a', announced: '2025-03-01' }),
      contract({ id: 'b', announced: '2026-03-01' }),
    ]).contracts.map((c) => c.id)
    expect(ids).toEqual(['b', 'a'])
  })

  it('puts on demand and CoreWeave on the same scale', () => {
    const out = run([])
    expect(out.on_demand.map((o) => [o.gpu, o.usd_per_h100e_hour])).toEqual([
      ['H100', 4],
      ['B200', 3],
    ])
    // Q3 has 2,208 hours; a quarter with no revenue per MW is left out.
    expect(out.coreweave).toEqual([
      { quarter: 'Q3 2026', period_end: '2026-09-30', usd_per_h100e_hour: 1.5 },
    ])
  })
})
