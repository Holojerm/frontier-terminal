// The stamp-keyed HTML cache's decision rules.
//
// The guarantee under test is that the key, not a timer, is what makes a stale
// document unreachable — so the interesting cases are the ones that change the
// key, and the ones that must never be cached at all.

import { describe, expect, it } from 'vitest'

// A new stamp and a new path each change the key: html-cache-edge.test.ts proves both
// against the real Cache API.
describe('htmlCacheKey', () => {
  it('includes the year, so the footer does not say last year after midnight on Jan 1', () => {
    // The one part of the render that is not a function of (path, stamp):
    // app/layouts/default.vue prints new Date().getFullYear().
    const stamp = '2026-12-31T23:59:00.000Z'
    expect(htmlCacheKey('/', stamp, 2026)).not.toBe(htmlCacheKey('/', stamp, 2027))
  })

  it('treats an unpolled database as an ordinary case, not an error', () => {
    expect(htmlCacheKey('/', null, 2026)).toContain('never-polled')
  })
})

describe('isCacheableDocument', () => {
  it('caches a plain GET of a public page', () => {
    expect(isCacheableDocument({ method: 'GET', path: '/' })).toBe(true)
    expect(isCacheableDocument({ method: 'GET', path: '/labs/openai' })).toBe(true)
  })

  it('never caches a non-GET', () => {
    for (const method of ['POST', 'HEAD', 'PUT', 'DELETE']) {
      expect(isCacheableDocument({ method, path: '/' })).toBe(false)
    }
  })

  it('refuses a query string rather than keying on it', () => {
    // An open set an attacker can walk to fill the cache with near-identical
    // copies, and no public page here varies on one.
    expect(isCacheableDocument({ method: 'GET', path: '/prices?sort=asc' })).toBe(false)
  })

  it('leaves the API and the dev-only route alone', () => {
    expect(isCacheableDocument({ method: 'GET', path: '/api/prices' })).toBe(false)
    expect(isCacheableDocument({ method: 'GET', path: '/_nuxt/entry.js' })).toBe(false)
    expect(isCacheableDocument({ method: 'GET', path: '/design-system' })).toBe(false)
    expect(isCacheableDocument({ method: 'GET', path: '/subscribe/confirm' })).toBe(false)
    expect(isCacheableDocument({ method: 'GET', path: '/subscribe/unsubscribe?u=x' })).toBe(false)
  })
})

describe('isStorableResponse', () => {
  const html = { 'content-type': 'text/html;charset=utf-8' }

  it('stores a 200 HTML document', () => {
    expect(isStorableResponse({ statusCode: 200, headers: html, body: '<html></html>' })).toBe(true)
  })

  it('never stores an error page', () => {
    // A 404 or 500 cached under a stamp would outlive the condition that caused
    // it — the stamp only moves on a poll, not on a fix.
    for (const statusCode of [404, 429, 500, 503]) {
      expect(isStorableResponse({ statusCode, headers: html, body: '<html></html>' })).toBe(false)
    }
  })

  it('never stores a non-HTML or empty body', () => {
    expect(
      isStorableResponse({
        statusCode: 200,
        headers: { 'content-type': 'application/json' },
        body: '{}',
      }),
    ).toBe(false)
    expect(isStorableResponse({ statusCode: 200, headers: html, body: '' })).toBe(false)
    expect(isStorableResponse({ statusCode: 200, headers: html, body: undefined })).toBe(false)
  })

  it('never stores a page that rendered around a failed data request', () => {
    // A 200 with "Part of this page didn't load" on it. Stored, every reader
    // got it until the next poll (the front page, 2026-12-09).
    expect(
      isStorableResponse({
        statusCode: 200,
        headers: { ...html, [DEGRADED_HEADER]: '1' },
        body: '<html></html>',
      }),
    ).toBe(false)
  })

  it('tolerates a header name in any case, since h3 does not normalise these', () => {
    expect(
      isStorableResponse({
        statusCode: 200,
        headers: { 'Content-Type': 'text/html' },
        body: '<p>',
      }),
    ).toBe(true)
  })
})

describe('headerValue', () => {
  it('is case-insensitive and safe on absent headers', () => {
    expect(headerValue({ 'Content-Type': 'text/html' }, 'content-type')).toBe('text/html')
    expect(headerValue(undefined, 'content-type')).toBeUndefined()
    expect(headerValue({}, 'content-type')).toBeUndefined()
  })
})

describe('the storage contract', () => {
  it('keeps entries long enough to outlast a poll window, since the key does the work', () => {
    // 30-minute poll cadence (wrangler.toml [triggers]); the TTL is garbage
    // collection, so it only has to exceed that.
    expect(HTML_CACHE_TTL_SECONDS).toBeGreaterThan(30 * 60)
  })

  it('lets a browser reuse a document for one minute, never longer than the poll', () => {
    const maxAge = Number(/max-age=(\d+)/.exec(HTML_CLIENT_CACHE_CONTROL)![1])
    expect(maxAge).toBeLessThanOrEqual(60)
    expect(HTML_CLIENT_CACHE_CONTROL).toMatch(/^public/)
  })
})

describe('the cold-render cap', () => {
  it('never counts a local server, and counts every real address', () => {
    for (const ip of [undefined, '127.0.0.1', '::1', '::ffff:127.0.0.1']) {
      expect(isLocalClient(ip)).toBe(true)
    }
    for (const ip of ['213.209.159.133', '2001:db8::1', '10.0.0.1']) {
      expect(isLocalClient(ip)).toBe(false)
    }
  })

  it('answers a 429 that says when to come back and that nothing may store', () => {
    const refused = refusedRender(42)
    expect(refused.statusCode).toBe(429)
    expect(refused.headers['retry-after']).toBe('42')
    expect(refused.headers['cache-control']).toBe('no-store')
    // Never storable, so the renderer wrapper could not cache it even unmarked.
    expect(isStorableResponse(refused)).toBe(false)
  })
})
