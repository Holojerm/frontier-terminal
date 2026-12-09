import { describe, expect, it } from 'vitest'

import { EMPTY } from '#layers/core/shared/utils/empty-states'
import { limitGap } from '../shared/utils/limits'
import {
  contextWindowGap,
  priceCells,
  pricePair,
  priceSideGap,
  skuCountGap,
  skuPriceGap,
} from '../shared/utils/price-gaps'

describe('the price table’s gaps', () => {
  it('states a SKU with no context window as the vendor’s silence', () => {
    expect(contextWindowGap('genie-4')).toEqual({
      title: EMPTY.notDisclosed,
      reason: 'No page we read for this model states a context window.',
      name: 'Why genie-4 has no context window',
    })
  })

  const row = (model: string, tier: string, values: Record<string, number | null>) => ({
    model,
    tier,
    values,
    text: null,
  })
  const rows = [
    row('spend cap', 'Start', { 'USD per month': 500 }),
    row('genie-4', 'Start', { RPM: 50 }),
    row('genie-4', 'Build', { RPM: 1000, TPM: 80_000 }),
  ]

  it('states a metric the page prints for the model at another tier only', () => {
    expect(limitGap('TPM', rows[1]!, rows)).toEqual({
      title: EMPTY.notDisclosed,
      reason: 'The page prints TPM for genie-4 at another tier, not at Start.',
      name: 'Why genie-4 has no TPM at Start',
    })
  })

  it('states nothing under a column that belongs to another of the page’s tables', () => {
    expect(limitGap('RPM', rows[0]!, rows)).toBeNull()
    expect(limitGap('USD per month', rows[2]!, rows)).toBeNull()
  })
})

describe('a SKU’s price cells', () => {
  const sku = (input: number | null, cached: number | null, output: number | null) => ({
    provider: 'openai',
    model_slug: 'genie-4',
    input_per_mtok: input,
    cached_input_per_mtok: cached,
    output_per_mtok: output,
  })
  const texts = (cells: ReturnType<typeof priceCells>) =>
    Object.values(cells).map((c) => c?.value ?? null)

  it('prints every price the page lists', () => {
    expect(priceCells(sku(3, 0.3, 15))).toEqual({
      input: { value: '$3.00', gap: null },
      cached: { value: '$0.30', gap: null },
      output: { value: '$15.00', gap: null },
    })
    // A real zero is a price.
    expect(priceCells(sku(0, null, 0)).input).toEqual({ value: '$0.00', gap: null })
  })

  it('states a SKU with no price once, and leaves its other cells out', () => {
    const cells = priceCells(sku(null, null, null))
    expect(cells.input).toEqual({
      value: null,
      gap: { ...skuPriceGap('openai'), name: 'Why genie-4 has no price' },
    })
    expect([cells.cached, cells.output]).toEqual([null, null])
    expect(priceCells({ ...sku(null, null, null), provider: 'moonshot' }).input?.gap?.title).toBe(
      EMPTY.notReadable,
    )
  })

  it('states the one side a priced SKU lacks, and leaves an unlisted cached price out', () => {
    const cells = priceCells(sku(0.1, null, null))
    expect(cells.input).toEqual({ value: '$0.10', gap: null })
    expect(cells.cached).toBeNull()
    expect(cells.output).toEqual({ value: null, gap: priceSideGap('output', 'genie-4') })
    expect(priceSideGap('output', 'genie-4')).toEqual({
      title: EMPTY.notDisclosed,
      reason: 'The lab’s page lists no output price for this model.',
      name: 'Why genie-4 has no output price',
    })
  })

  it('never prints a missing price as a zero, a blank or a dash', () => {
    for (const row of [sku(null, null, null), sku(1, null, null), sku(null, null, 2)]) {
      for (const text of texts(priceCells(row))) {
        if (text !== null) expect(text).toMatch(/^\$\d/)
      }
    }
    expect(texts(priceCells(sku(null, null, null)))).toEqual([null, null, null])
  })

  it('reads a priced pair on one line, or the side it has', () => {
    expect(pricePair(sku(3, null, 15))).toBe('$3.00 / $15.00')
    expect(pricePair(sku(0.1, null, null))).toBe('$0.10 in')
    expect(pricePair(sku(null, null, 2))).toBe('$2.00 out')
    expect(pricePair(sku(null, null, null))).toBeNull()
  })

  it('tells a count that didn’t load from a lab with no SKU read', () => {
    expect(skuCountGap(12)).toBeNull()
    expect(skuCountGap(undefined)).toEqual({
      title: EMPTY.notReadable,
      reason: 'The figure didn’t load.',
    })
    expect(skuCountGap(0)).toEqual({
      title: EMPTY.notReadable,
      reason: 'No SKU read from this lab’s pages yet.',
    })
  })
})
