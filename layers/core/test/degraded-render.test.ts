// Which failed data requests make a render one that nothing may keep.

import { describe, expect, it } from 'vitest'

describe('isDegradingError', () => {
  it('counts a server failure, a rate limit and a request that got no answer', () => {
    // The shape Nuxt stores in payload._errors: both spellings of the status.
    expect(
      isDegradingError({ statusCode: 503, status: 503, message: 'Database unavailable' }),
    ).toBe(true)
    expect(isDegradingError({ statusCode: 500 })).toBe(true)
    expect(isDegradingError({ status: 429 })).toBe(true)
    expect(isDegradingError(new Error('fetch failed'))).toBe(true)
  })

  it('leaves out a request that was answered with "not there"', () => {
    // The same answer on every render until the data changes, and a change
    // moves the cache key.
    expect(isDegradingError({ statusCode: 404 })).toBe(false)
    expect(isDegradingError({ statusCode: 400 })).toBe(false)
  })

  it('reads a request that succeeded as no error', () => {
    expect(isDegradingError(undefined)).toBe(false)
    expect(isDegradingError(null)).toBe(false)
  })
})

describe('isDegradedRender', () => {
  it('is true when any one request failed', () => {
    // Nuxt keeps a key per request, undefined for the ones that answered.
    expect(isDegradedRender({ a: undefined, b: { statusCode: 503 }, c: undefined })).toBe(true)
  })

  it('is false for a clean render, an expected 404 and a page with no requests', () => {
    expect(isDegradedRender({ a: undefined, b: null })).toBe(false)
    expect(isDegradedRender({ a: { statusCode: 404 } })).toBe(false)
    expect(isDegradedRender({})).toBe(false)
    expect(isDegradedRender(undefined)).toBe(false)
  })
})
