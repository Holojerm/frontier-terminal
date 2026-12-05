import { describe, expect, it } from 'vitest'

import { hasInteriorGap } from '../app/utils/series-gaps'
describe('hasInteriorGap', () => {
  it('is a null with a value on each side', () => {
    expect(hasInteriorGap([1, null, 2])).toBe(true)
    expect(hasInteriorGap([1, null, null, 0])).toBe(true)
  })

  it('is not a late start, an early stop, a zero or an empty series', () => {
    expect(hasInteriorGap([null, null, 1, 2])).toBe(false)
    expect(hasInteriorGap([1, 2, null])).toBe(false)
    expect(hasInteriorGap([1, 0, 2])).toBe(false)
    expect(hasInteriorGap([])).toBe(false)
    expect(hasInteriorGap([null, null])).toBe(false)
  })
})
