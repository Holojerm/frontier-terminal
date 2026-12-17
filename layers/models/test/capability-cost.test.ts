import { describe, expect, it } from 'vitest'

import type { CapabilityRow } from '../shared/types/capability'
import {
  blendedPrice,
  costFront,
  costFronts,
  costLead,
  costPoints,
  yearBefore,
  type CostPrice,
} from '../shared/utils/capability-cost'

const model = (
  name: string,
  released: string,
  eci: number,
  price_key: string | null = `model:openai:${name}`,
  interval: [number, number] | null = [eci - 2, eci + 2],
): CapabilityRow =>
  ({
    model: name,
    lab: 'openai',
    organization: 'OpenAI',
    released,
    eci,
    ci_low: interval?.[0] ?? null,
    ci_high: interval?.[1] ?? null,
    price_key,
    price_match: price_key ? 'name' : null,
    price_gap: price_key ? null : 'unlisted',
  }) as CapabilityRow

const price = (
  name: string,
  input: number | null,
  output: number | null,
  removed = false,
): CostPrice => ({
  entity_key: `model:openai:${name}`,
  input_per_mtok: input,
  output_per_mtok: output,
  removed,
  source_url: `https://example.com/${name}`,
  fetched_at: '2026-12-17T00:00:00Z',
})

describe('blendedPrice', () => {
  it('weighs input three to one against output', () => {
    expect(blendedPrice(1, 5)).toBe(2)
    expect(blendedPrice(21, 168)).toBe(57.75)
  })
})

describe('costPoints', () => {
  it('keeps a model whose price row lists both prices, cheapest first', () => {
    const points = costPoints(
      [
        model('big', '2026-06-01', 170),
        model('small', '2026-06-01', 150),
        model('unlinked', '2026-06-01', 160, null),
        model('embedding', '2026-06-01', 120),
        model('orphan', '2026-06-01', 130),
      ],
      [price('big', 8, 40), price('small', 0.1, 0.5, true), price('embedding', 0.02, null)],
    )
    expect(points.map((p) => p.model)).toEqual(['small', 'big'])
    expect(points[0]).toMatchObject({
      blended: 0.2,
      input: 0.1,
      output: 0.5,
      delisted: true,
      source_url: 'https://example.com/small',
    })
  })
})

describe('costFront', () => {
  it('keeps each model that outscores every cheaper one', () => {
    const points = costPoints(
      [
        model('a', '2026-01-01', 140),
        model('b', '2026-01-01', 135),
        model('c', '2026-01-01', 160),
        model('d', '2026-01-01', 160),
        model('e', '2026-01-01', 170),
      ],
      [price('a', 1, 1), price('b', 2, 2), price('c', 4, 4), price('d', 8, 8), price('e', 16, 16)],
    )
    expect(costFront(points).map((p) => p.model)).toEqual(['a', 'c', 'e'])
  })

  it('takes the higher score of two models at one price', () => {
    const points = costPoints(
      [model('low', '2026-01-01', 140), model('high', '2026-01-01', 150)],
      [price('low', 1, 1), price('high', 1, 1)],
    )
    expect(costFront(points).map((p) => p.model)).toEqual(['high'])
  })
})

describe('yearBefore', () => {
  it('is the same day a year earlier, and 28 February for a leap day', () => {
    expect(yearBefore('2026-12-17')).toBe('2025-12-17')
    expect(yearBefore('2028-02-29')).toBe('2027-02-28')
  })
})

describe('costFronts', () => {
  const rows = [
    model('old-cheap', '2025-06-01', 140),
    model('old-best', '2025-12-17', 157, undefined, [155, 159]),
    model('old-gone', '2025-03-01', 150),
    model('new-cheap', '2026-09-01', 156.5, undefined, [154, 158]),
    model('new-clear', '2026-12-01', 160, undefined, [157.5, 163]),
    model('new-best', '2026-12-11', 175),
  ]
  const prices = [
    price('old-cheap', 0.4, 0.4),
    price('old-best', 21, 168),
    price('old-gone', 0.2, 0.2, true),
    price('new-cheap', 0.1, 0.1),
    price('new-clear', 0.3, 0.3),
    price('new-best', 8, 40),
  ]
  const points = costPoints(rows, prices)

  it('draws today from the models still listed', () => {
    const { now } = costFronts(points, '2026-12-17')
    expect(now.map((p) => p.model)).toEqual(['new-cheap', 'new-clear', 'new-best'])
  })

  it('draws a year earlier from every model released by then, delisted or listed', () => {
    const { then, cutoff } = costFronts(points, '2026-12-17')
    expect(cutoff).toBe('2025-12-17')
    expect(then.map((p) => p.model)).toEqual(['old-gone', 'old-best'])
  })

  it('leads with the cheapest listed model whose whole interval clears the old best', () => {
    // new-cheap is cheaper, but its interval spans the old best's score.
    expect(costLead(points, '2025-12-17')).toMatchObject({
      then: { model: 'old-best' },
      now: { model: 'new-clear' },
    })
  })

  it('has no lead when nothing listed clears the old best, or nothing is that old', () => {
    expect(costLead(costPoints(rows.slice(0, 3), prices), '2025-12-17')).toBeNull()
    expect(costLead(points, '2024-01-01')).toBeNull()
  })
})
