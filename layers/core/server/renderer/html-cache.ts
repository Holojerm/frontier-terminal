// The stamp-keyed HTML cache (layers/core/server/utils/html-cache.ts) wrapped
// around Nuxt's renderer: a hit answers without rendering, a miss renders and
// stores the body. modules/html-cache.ts makes this Nitro's `renderer.handler`,
// so it runs after every server middleware (the canonical-host redirect, the
// as_of refusal) and inside the route-rule layer, which adds the `routeRules`
// headers (CSP, HSTS, securityHeaders in nuxt.config.ts) to whatever it
// returns. A middleware could not serve hits: it would run ahead of the
// canonical-host redirect. A render the cache did not answer spends
// COLD_RENDER_LIMITER first, the per-IP cap that keeps one scraper from
// overloading D1 for every reader.
//
// FAILS OPEN: a missing `caches` binding, a Cache API throw or an unreachable D1
// falls through to a normal render. `caches` does not exist under Node, so
// `nuxt dev` shows no `x-html-cache` header; layers/core/test/html-cache-edge.test.ts
// covers the Cache API half in workerd.

import nuxtRenderer from '#html-cache/nuxt-renderer'
import { defineHandler, type H3Event } from 'nitro/h3'

/** The Cache API, or undefined off Cloudflare. A runtime detect, not a flag. */
function edgeCache(): Cache | undefined {
  const c = (globalThis as { caches?: { default?: Cache } }).caches
  return c && typeof c.default?.match === 'function' ? c.default : undefined
}

/** Adds this request's Server-Timing (see utils/server-timing.ts), with the whole render as `total`. */
function withServerTiming(response: Response, event: H3Event): Response {
  const timings = event.context.serverTimings as ServerTiming[] | undefined
  const startedAt = event.context.renderStartedAt as number | undefined
  if (!timings || startedAt === undefined) return response
  const total = { name: 'total', dur: Date.now() - startedAt }
  response.headers.set('server-timing', serverTimingHeader([...timings, total]))
  return response
}

/**
 * Spends one of COLD_RENDER_LIMITER's renders for this IP, or returns the 429 to
 * send instead. Runs on every render the cache did not answer, query-string
 * paths included, so a cache-busting parameter does not dodge it. Fails open
 * like rateLimit(): with D1 down the render fails anyway.
 */
async function refuseColdRender(event: H3Event): Promise<Response | undefined> {
  const ip = clientIp(event)
  if (ip === undefined || isLocalClient(ip)) return undefined
  // Not while D1 is overloaded: the count is a write, and the render reads KV.
  if (isD1Paused()) return undefined
  const { name, limit, windowSeconds } = COLD_RENDER_LIMITER
  const verdict = await checkRateLimit(
    { store: d1RateLimitStore(db) },
    { key: `${name}:${ip}`, limit, windowSeconds },
  )
  if (verdict.backend === 'unavailable') {
    pauseOnOverload(new Error(verdict.error))
    logEvent('warn', 'rate_limit_unavailable', { name, error: verdict.error })
    return undefined
  }
  if (verdict.allowed) return undefined
  logEvent('warn', 'rate_limited', { name, path: pathForLog(event.path), backend: verdict.backend })
  const refused = refusedRender(verdict.resetSeconds)
  return new Response(refused.body, {
    status: refused.statusCode,
    statusText: refused.statusMessage,
    headers: refused.headers,
  })
}

interface CacheLookup {
  /** Where a miss is stored: the key it missed on, not a re-read stamp that may have moved mid-render. */
  key: string
  hit: Response | undefined
}

/** The cache entry for this request, or undefined when the path is never cached or the lookup failed. */
async function readCache(event: H3Event, cache: Cache): Promise<CacheLookup | undefined> {
  if (!isCacheableDocument({ method: event.method, path: event.path })) return undefined

  const timings: ServerTiming[] = []
  event.context.serverTimings = timings
  event.context.renderStartedAt = Date.now()

  try {
    // The same composite stamp the KV payloads key on, so a judge run
    // rotates the HTML too rather than waiting for the next poll.
    const stamp = await timed(timings, 'stamp', () =>
      sharedTerminalStamp(withDatabaseFault(() => terminalStamps(db))),
    )
    // Keyed by build as well as poll, so a deploy never serves the last build's HTML.
    const build = useRuntimeConfig().public.buildSha || 'dev'
    const key = htmlCacheKey(`/${build}${event.path}`, stamp.key, new Date().getUTCFullYear())

    const hit = await timed(timings, 'html-cache', () => cache.match(new Request(key)))
    timings.at(-1)!.desc = hit ? 'hit' : 'miss'
    if (!hit) return { key, hit: undefined }

    const sidecar = hit.headers.get(HEADER_SIDECAR)
    const headers = new Headers((sidecar ? JSON.parse(sidecar) : {}) as Record<string, string>)
    headers.set(CACHE_STATUS, 'hit')
    // The stored Cache-Control is storage policy and stops here: replaying
    // it would put the staleness back in the browser, where nothing rotates it.
    headers.set('cache-control', HTML_CLIENT_CACHE_CONTROL)
    return { key, hit: new Response(hit.body, { status: 200, headers }) }
  } catch (error) {
    console.warn(JSON.stringify({ kind: 'html_cache_read_failed', error: String(error) }))
    return undefined
  }
}

/** Stores a rendered 200 document under the key it missed on, and returns what to send. */
async function storeRender(
  event: H3Event,
  cache: Cache,
  key: string,
  rendered: Response,
): Promise<Response> {
  const type = rendered.headers.get('content-type')
  if (rendered.status !== 200 || !type?.includes('text/html')) return rendered
  const body = await rendered.text()
  const headers = Object.fromEntries(rendered.headers)
  const response = new Response(body, {
    status: rendered.status,
    statusText: rendered.statusText,
    headers: rendered.headers,
  })
  if (!isStorableResponse({ statusCode: rendered.status, headers, body })) {
    if (response.headers.has(DEGRADED_HEADER)) {
      // A data request failed mid-render. Not kept here, and not by the
      // reader's browser either, so the next load renders again.
      response.headers.set('cache-control', 'no-store')
      logEvent('warn', 'degraded_render', { path: pathForLog(event.path) })
    }
    return response
  }

  // Says which path served this. A cache whose hit rate cannot be observed is
  // a cache nobody notices has stopped working.
  response.headers.set(CACHE_STATUS, 'miss')
  // After `headers` is captured for the sidecar: a stored timing would be
  // replayed on every later hit as if it described that request.
  withServerTiming(response, event)
  // Not in the sidecar: the stored copy has its own storage policy.
  response.headers.set('cache-control', HTML_CLIENT_CACHE_CONTROL)

  const stored = new Response(body, {
    headers: {
      'content-type': type,
      'cache-control': `public, max-age=${HTML_CACHE_TTL_SECONDS}`,
      [HEADER_SIDECAR]: JSON.stringify(headers),
    },
  })
  // waitUntil, so storing never delays the response.
  event.waitUntil(
    cache.put(new Request(key), stored).catch((error: unknown) => {
      console.warn(JSON.stringify({ kind: 'html_cache_write_failed', error: String(error) }))
    }),
  )
  return response
}

/** This isolate's memory of the pages it last put on the warm list (utils/cache-warm.ts). */
const demandSeen = new Map<string, number>()

/**
 * Puts a page a reader opened on the cache warm's list, hit or miss. The
 * warm's own renders carry no client IP, so they never count and the list
 * cannot keep itself alive.
 */
function recordDemand(event: H3Event, status: number): void {
  if (status !== 200) return
  if (!isCacheableDocument({ method: event.method, path: event.path })) return
  if (isLocalClient(clientIp(event))) return
  if (!shouldRecordDemand(demandSeen, event.path, Date.now())) return
  event.waitUntil(
    kv
      .setItem(warmDemandKey(event.path), 1, { ttl: WARM_DEMAND_TTL_SECONDS })
      .catch((error: unknown) => {
        console.warn(JSON.stringify({ kind: 'warm_demand_write_failed', error: String(error) }))
      }),
  )
}

export default defineHandler(async (event) => {
  const cache = edgeCache()
  const lookup = cache ? await readCache(event, cache) : undefined
  if (lookup?.hit) {
    recordDemand(event, lookup.hit.status)
    return withServerTiming(lookup.hit, event)
  }

  const refused = await refuseColdRender(event).catch((error: unknown) => {
    console.warn(JSON.stringify({ kind: 'cold_render_check_failed', error: String(error) }))
    return undefined
  })
  if (refused) return refused

  const rendered = await nuxtRenderer.fetch(event.req)
  recordDemand(event, rendered.status)
  return cache && lookup ? storeRender(event, cache, lookup.key, rendered) : rendered
})
