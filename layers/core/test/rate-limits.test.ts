// The terminal's second native rate-limit budget. Core's registry decides which
// binding serves a call site from the numbers alone, so these tests pin the
// three facts that fail silently otherwise: the registered spec matches the
// deployed binding, and public reads and renders are counted natively, not in D1.

import { env } from 'cloudflare:test'
import { afterEach, describe, expect, it } from 'vitest'

import WRANGLER_TOML from '../../../wrangler.toml?raw'
import { siteExportVerdict } from '../server/utils/rate-limits'

const fake = (): NativeRateLimiter => ({ limit: async () => ({ success: true }) })

// Reads every [[ratelimits]] block out of wrangler.toml. miniflare builds the bindings from this
// same file, so the text is the deployed number. Exhausting the binding instead was both slow
// (1,200 sequential calls blew the 5 s test timeout on a Workers Build) and wall-clock
// dependent: its windows align to the clock, so a run that straddled a boundary let the extra
// call through.
function declaredLimits(): Map<string, { limit: number; period: number }> {
  const declared = new Map<string, { limit: number; period: number }>()
  for (const [, body] of WRANGLER_TOML.matchAll(/^\[\[ratelimits\]\]\n((?:(?!\[).*\n?)*)/gm)) {
    const name = /^name\s*=\s*"([^"]+)"/m.exec(body!)?.[1]
    if (name) {
      declared.set(name, {
        limit: Number(/limit\s*=\s*(\d+)/.exec(body!)?.[1]),
        period: Number(/period\s*=\s*(\d+)/.exec(body!)?.[1]),
      })
    }
  }
  return declared
}

afterEach(() => clearNativeLimitersForTest())

describe('READ_PATH_LIMITER', () => {
  it('registers beside core’s limiter and routes a 60/60s read to its own binding', () => {
    registerNativeLimiter(READ_PATH_LIMITER)
    expect(getNativeLimiters()).toEqual([NATIVE_LIMITER, READ_PATH_LIMITER])

    const writer = fake()
    const reader = fake()
    const natives = { [NATIVE_LIMITER.binding]: writer, [READ_PATH_LIMITER.binding]: reader }
    expect(nativeFor(natives, { limit: 60, windowSeconds: 60 })).toBe(reader)
    expect(nativeFor(natives, { limit: 30, windowSeconds: 60 })).toBe(writer)
  })

  it('spends the cold-render and permalink budgets on a native limiter, never D1', () => {
    registerNativeLimiter(READ_PATH_LIMITER)
    const { binding, limit, windowSeconds } = COLD_RENDER_LIMITER
    registerNativeLimiter({ binding, limit, windowSeconds })
    for (const spec of Object.values(KEYED_READ_LIMITERS)) registerNativeLimiter(spec)
    const natives = Object.fromEntries(getNativeLimiters().map((s) => [s.binding, fake()]))
    expect(nativeFor(natives, COLD_RENDER_LIMITER)).toBe(natives[binding])
    expect(nativeFor(natives, { limit: PERMALINK_LIMIT, windowSeconds: 60 })).toBe(
      natives.RATE_LIMITER_600,
    )
  })

  it('counts every anonymous export against one site-wide budget, on the count alone', async () => {
    // A crawler spread over many addresses passes every per-IP budget (2026-12-07).
    registerNativeLimiter(READ_PATH_LIMITER)
    for (const spec of Object.values(KEYED_READ_LIMITERS)) registerNativeLimiter(spec)
    const natives = Object.fromEntries(getNativeLimiters().map((s) => [s.binding, fake()]))
    expect(nativeFor(natives, SITE_EXPORT_LIMITER)).toBeUndefined()

    const buckets = new Set<string>()
    let count = 0
    const store: RateLimitStore = {
      hit: async (bucket, _expires, cost) => {
        buckets.add(bucket)
        return (count += cost)
      },
    }
    const now = Date.UTC(2026, 11, 7, 16, 10, 0)
    for (let i = 0; i < SITE_EXPORT_LIMITER.limit; i++) {
      expect((await siteExportVerdict(store, now)).allowed).toBe(true)
    }
    expect(await siteExportVerdict(store, now)).toMatchObject({ allowed: false, backend: 'd1' })
    expect(buckets.size).toBe(1)
  })

  it('matches the [[ratelimits]] block in wrangler.toml', () => {
    const binding = (env as unknown as Record<string, NativeRateLimiter | undefined>)[
      READ_PATH_LIMITER.binding
    ]
    expect(binding, `no [[ratelimits]] block named ${READ_PATH_LIMITER.binding}`).toBeDefined()
    expect(declaredLimits().get(READ_PATH_LIMITER.binding)).toEqual({
      limit: READ_PATH_LIMITER.limit,
      period: READ_PATH_LIMITER.windowSeconds,
    })
  })
})

describe('KEYED_READ_LIMITERS', () => {
  it('registers each tier beside the read path, and routes its budget to its own binding', () => {
    registerNativeLimiter(READ_PATH_LIMITER)
    for (const spec of Object.values(KEYED_READ_LIMITERS)) registerNativeLimiter(spec)
    const natives = Object.fromEntries(getNativeLimiters().map((s) => [s.binding, fake()]))
    for (const spec of Object.values(KEYED_READ_LIMITERS)) {
      expect(nativeFor(natives, spec)).toBe(natives[spec.binding])
    }
    // A key's export budget is the read path's pair, and its payload budget
    // the research tier's, so both run native.
    expect(nativeFor(natives, { limit: KEYED_EXPORT_LIMIT, windowSeconds: 60 })).toBe(
      natives[READ_PATH_LIMITER.binding],
    )
    expect(nativeFor(natives, { limit: PAYLOAD_LIMIT, windowSeconds: 60 })).toBe(
      natives[KEYED_READ_LIMITERS.research.binding],
    )
  })

  it('matches the [[ratelimits]] blocks in wrangler.toml', () => {
    const declared = declaredLimits()
    for (const spec of [COLD_RENDER_LIMITER, ...Object.values(KEYED_READ_LIMITERS)]) {
      const binding = (env as unknown as Record<string, NativeRateLimiter | undefined>)[
        spec.binding
      ]
      expect(binding, `no [[ratelimits]] block named ${spec.binding}`).toBeDefined()
      expect(declared.get(spec.binding), `wrangler.toml disagrees on ${spec.binding}`).toEqual({
        limit: spec.limit,
        period: spec.windowSeconds,
      })
    }
  })
})
