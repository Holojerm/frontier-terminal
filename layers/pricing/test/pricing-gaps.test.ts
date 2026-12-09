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

  it('names the metric a limits row lacks', () => {
    expect(limitGap('RPM', 'genie-4')).toEqual({
      title: EMPTY.notDisclosed,
      reason: 'The page prints no RPM for this model and tier.',
      name: 'Why genie-4 has no RPM',
    })
  })
})
