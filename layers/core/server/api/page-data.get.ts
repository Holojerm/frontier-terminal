// GET /api/page-data?path=/hiring: a page's hydration payload (`__NUXT_DATA__`)
// without the page, for layers/core/app/plugins/page-prefetch.client.ts. Fetched
// in-process, so it comes from the stamp-keyed HTML cache or a fresh render and
// is never older than the poll stamp (layers/core/server/utils/html-cache.ts).
// Nuxt's own `/<path>/_payload.json` would need `cache`/`isr` route rules, which
// bring a time-based cache.

import { z } from 'zod'

const PAYLOAD_RE = /<script[^>]*\bid="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/

const querySchema = z.object({
  // A path, not a URL: no scheme, host, query or fragment, nothing to traverse.
  path: z
    .string()
    .max(200)
    .regex(/^\/[A-Za-z0-9\-._~:/]*$/),
})

export default defineEventHandler(async (event) => {
  await rateLimitTerminal(event, { name: 'page-data', limit: 60, windowSeconds: 60 })
  // The schema strips unknown keys, so an as_of would be dropped and today's
  // page served under it.
  refuseAsOf(event, 'page-data')
  const { path } = await getValidatedQuery(event, querySchema.parse)
  if (!isCacheableDocument({ method: 'GET', path })) {
    throw createError({ statusCode: 400, statusMessage: 'Not a public page' })
  }

  // In-process (Nitro's local fetch), with this request's headers and context,
  // so the render spends the same visitor's budget a page load would.
  const page = await event.fetch(path, { headers: { accept: 'text/html' } })
  if (page.status !== 200) {
    throw createError({ statusCode: page.status === 404 ? 404 : 502 })
  }
  // A render with a failed or last good payload is one moment's page. The
  // prefetch drops this answer and the click fetches for itself. Only a failed
  // one is an error: a 5xx is spooled, and a page drawn from last good payloads
  // in the seconds after a poll is the cache working.
  const degraded = page.headers.get(DEGRADED_HEADER)
  if (degraded === DEGRADED_STALE) {
    setResponseHeader(event, 'cache-control', 'no-store')
    setResponseStatus(event, 204)
    return null
  }
  if (degraded !== null) throw createError({ statusCode: 502 })
  const payload = (await page.text()).match(PAYLOAD_RE)?.[1]
  if (!payload) throw createError({ statusCode: 502 })

  setResponseHeaders(event, {
    'content-type': 'application/json; charset=utf-8',
    // As fresh as the page it came from, and no fresher: the browser keeps nothing.
    'cache-control': 'no-store',
    'x-robots-tag': 'noindex',
    [CACHE_STATUS]: page.headers.get(CACHE_STATUS) ?? 'none',
  })
  return payload
})
