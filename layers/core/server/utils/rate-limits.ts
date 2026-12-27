// The terminal's rate-limit budgets. Core (server/utils/rate-limit.ts) owns the
// mechanism; these are registered from layers/core/server/plugins/rate-limits.ts.

/**
 * The public read path: 60/60s for every /api/* route the pages fetch (core's
 * RATE_LIMITER, 30/60s, carries the export routes). This is the
 * `[[ratelimits]]` block RATE_LIMITER_60 in wrangler.toml and MUST match its
 * numbers: a mismatch doesn't throw, it silently stops the native path.
 * layers/core/test/rate-limits.test.ts probes the real binding.
 */
export const READ_PATH_LIMITER: NativeLimiterSpec = {
  binding: 'RATE_LIMITER_60',
  limit: 60,
  windowSeconds: 60,
}

/**
 * The budget for a permalink family (`/api/alerts/:id`, `/api/prices/:key`).
 *
 * Sized off the sitemap: robots.txt invites crawlers onto every public page, and
 * server/routes/sitemap.xml.get.ts lists one URL per SKU and one per alert,
 * hundreds each and growing. A smaller budget means every crawl half-completes
 * and gets errors on the most citable pages, so it must clear a whole pass in
 * one window, with room to grow.
 *
 * It is still a ceiling: 500/60s is about eight requests a second sustained,
 * which a scraping loop passes quickly. Both routes answer from the KV cache
 * behind an edge cache (TERMINAL_CACHE_CONTROL), so a hit that reaches this is
 * cheap.
 */
export const PERMALINK_LIMIT = 500

/**
 * Server renders of a page per IP: HTML cache misses only (renderer/html-cache.ts),
 * since a hit costs one stamp read and a cold render a dozen D1 reads plus the
 * page's /api calls.
 *
 * The /api budgets above cannot carry this. They run `exact: false` on a native
 * binding that counts per machine, and a scraper on fresh connections is never
 * stopped by it: one IP cold-rendering pages at about 4 a second across two
 * colos drove D1 into "overloaded" for a minute, failing every reader's page.
 * So this one is the exact D1 count, one upsert per cold render.
 *
 * 120 clears a whole sitemap pass (89 URLs on 2026-11-23) in one window, with
 * room to grow, and holds one IP to two cold renders a second.
 */
export const COLD_RENDER_LIMITER = { name: 'cold-render', limit: 120, windowSeconds: 60 } as const

/**
 * Licensee keys (layers/core/server/utils/api-access.ts), counted per key on
 * their tier's own native binding: at ten or twenty requests a second, a KV
 * counter would overrun KV's one-write-a-second-per-key limit. Each MUST match
 * its `[[ratelimits]]` block in wrangler.toml (layers/core/test/rate-limits.test.ts
 * probes them).
 *
 *   research    600/60s on every /api route and the bulk feed.
 *   systematic  1,200/60s, for a client that syncs the API on a schedule.
 *
 * The native binding counts per Cloudflare location; a licensee's servers sit in
 * one place, so that is the budget they see.
 */
export const KEYED_READ_LIMITERS = {
  research: {
    binding: 'RATE_LIMITER_600',
    limit: REQUEST_BUDGETS.research.read,
    windowSeconds: 60,
  },
  systematic: {
    binding: 'RATE_LIMITER_1200',
    limit: REQUEST_BUDGETS.systematic.read,
    windowSeconds: 60,
  },
} as const satisfies Record<string, NativeLimiterSpec>

/**
 * A live `/export/<table>` reads the whole table from D1, so a key gets only
 * twice the anonymous budget here; the bulk feed (/export/bulk/manifest.json) is
 * for taking every table daily. 60/60s pairs with READ_PATH_LIMITER, so it runs
 * on that binding.
 */
export const KEYED_EXPORT_LIMIT = REQUEST_BUDGETS.research.export

/**
 * Anonymous /export table reads from every caller together, on top of each IP's
 * 30/60s. Each read walks a whole table in D1, and a crawler spreads one pass
 * over many addresses, so no per-IP budget sees it: on 2026-12-07 Googlebot
 * took 160 exports in four minutes, 105 of them in one, and D1 answered
 * "overloaded" to the reads in that minute. Past 40 a caller gets a 429 with
 * Retry-After, which crawlers read as "slow down". Keys spend their own budgets
 * and never count here. No native binding has these numbers, so this is always
 * the exact count.
 *
 * It bounds a minute, not a second: on 2026-12-27 a scanner asked for 35 exports in four
 * seconds, under this cap, and took D1 down. How many are read at once is the compute
 * gate's to hold (compute-gate.ts › EXPORT_SLOTS), which also stands when D1, and so this
 * count, is out.
 */
export const SITE_EXPORT_LIMITER = { name: 'export-site', limit: 40, windowSeconds: 60 } as const

/** One read against SITE_EXPORT_LIMITER: a single count every anonymous caller shares. */
export function siteExportVerdict(store: RateLimitStore, now?: number) {
  const { name, limit, windowSeconds } = SITE_EXPORT_LIMITER
  return checkRateLimit({ store }, { key: name, limit, windowSeconds }, now)
}

/** /export/payloads/<snapshot>, systematic keys only: one R2 read each, on the 600/60s binding. */
export const PAYLOAD_LIMIT = REQUEST_BUDGETS.systematic.payload
