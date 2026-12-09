import { describe, expect, it } from 'vitest'

import { EMPTY } from '#layers/core/shared/utils/empty-states'
import { limitGap } from '../shared/utils/limits'
import { contextWindowGap } from '../shared/utils/price-gaps'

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
