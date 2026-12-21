// A page render's API calls carry only `event.context`. Without the outer request's
// runtime and waitUntil every one of them wrote a rate-limit row to D1 and dropped its
// deferred work (#744).

import { describe, expect, it } from 'vitest'

function outerEvent() {
  const waited: Promise<unknown>[] = []
  const event = {
    req: {
      runtime: { cloudflare: { env: { RATE_LIMITER_60: {} } } },
      waitUntil: (p: Promise<unknown>) => void waited.push(p),
    } as PlatformRequest,
    context: {} as Record<string, unknown>,
  }
  inheritPlatform(event)
  return { event, waited }
}

describe('inheritPlatform', () => {
  it('gives a request made while serving another its runtime and waitUntil', () => {
    const { event, waited } = outerEvent()
    // As Nitro's serverFetch builds it: a new request, a copy of the context.
    const inner = { req: {} as PlatformRequest, context: { ...event.context } }
    inheritPlatform(inner)
    expect(inner.req.runtime).toBe(event.req.runtime)
    inner.req.waitUntil!(Promise.resolve())
    expect(waited).toHaveLength(1)
    expect(isInProcess(inner)).toBe(true)
  })

  it('does not take a request from outside, or the renderer handed the same one, for in-process', () => {
    const { event } = outerEvent()
    expect(isInProcess(event)).toBe(false)
    const rendered = { req: event.req, context: event.context }
    inheritPlatform(rendered)
    expect(isInProcess(rendered)).toBe(false)
    expect(isInProcess({ req: {}, context: {} })).toBe(false)
  })
})
