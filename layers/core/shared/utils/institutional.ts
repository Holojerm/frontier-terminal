// What a licensee key changes, in one place for the server and for /data.
//
// The rate limits here are the numbers the server enforces
// (layers/core/server/utils/rate-limits.ts reads them), so the page that documents
// them can't drift from the limiter. The license a key labels older rows with is
// PAID_LICENSE in shared/utils/license.ts.

/** Requests a minute, per route, for each caller. */
export const REQUEST_BUDGETS = {
  /** `asOf`: point-in-time payloads that have to be built, on all routes together. */
  anonymous: { read: 60, export: 30, asOf: 30 },
  research: { read: 600, export: 60 },
  systematic: { read: 1_200, export: 60, payload: 600 },
} as const

/**
 * The R2 bucket licensees read the full-history bulk files from over S3
 * (layers/core/server/utils/terminal-bulk.ts writes them there). Its
 * wrangler.toml binding is BULK_LICENSED.
 */
export const LICENSED_BUCKET = 'frontier-terminal-bulk-licensed'
