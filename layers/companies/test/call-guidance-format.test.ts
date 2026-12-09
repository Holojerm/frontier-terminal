import { describe, expect, it } from 'vitest'

import { callGuided, callValue } from '../shared/utils/call-guidance'

describe('call guidance figures', () => {
  it('prints a guide as stated, so a narrow range never reads as one figure', () => {
    // Fabrinet, 2026-08-17: "in the range of $1.375 billion to $1.425 billion".
    expect(callGuided({ bound: 'range', low: 1.375e9, high: 1.425e9, unit: 'USD' })).toBe(
      '$1.375B to $1.425B',
    )
    expect(callGuided({ bound: 'range', low: 23.5e9, high: 25e9, unit: 'USD' })).toBe(
      '$23.5B to $25B',
    )
    expect(callGuided({ bound: 'at_least', low: 33e9, high: 33e9, unit: 'USD' })).toBe(
      'At least $33B',
    )
    expect(callGuided({ bound: 'range', low: 50e6, high: 60e6, unit: 'USD' })).toBe('$50M to $60M')
  })

  it('prints a filed figure to three significant figures', () => {
    expect(callValue(1_447_200_000, 'USD')).toBe('$1.45B')
    expect(callValue(31_412_000_000, 'USD')).toBe('$31.4B')
    expect(callValue(41_588_000, 'USD')).toBe('$41.6M')
  })
})
