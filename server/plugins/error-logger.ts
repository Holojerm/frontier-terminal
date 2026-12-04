// Structured error logging for unhandled API errors.
//
// Two destinations:
//   1. console.error JSON → Cloudflare Logs (cheap, queryable, always on)
//   2. the `ops_events` spool → GET /api/fleet reports it and the fleet
//      dashboard emails the owner. This is the one that reaches someone who
//      isn't looking at a dashboard, which is the whole point. Awaited, because Workers cancels
//      in-flight promises once the response is sent and a 5xx is exactly the
//      path that sends one immediately.
//
// 4xx are skipped — they're expected client mistakes (404 on a bad slug, 429
// from the rate limiter) and would drown out real bugs.

// Explicit, not the Nitro auto-import that every sibling also spells out. This
// file is the one that runs while a 500 is already in flight, so a symbol that
// resolves to `undefined` at runtime — the failure .claude/docs/gotchas.md
// documents — would throw inside the error handler and take the log line with
// the exception it was trying to record.
import { db } from '@nuxthub/db'

import { errorDetail } from '#layers/core/server/utils/error-detail'

import { pathForLog, logEvent } from '../utils/log'
import { recordOpsEvent } from '../utils/ops'

export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('error', async (error, { event }) => {
    // Nitro 3 hands this hook an HTTPEvent, which has the Request but not h3 v1's
    // `event.path`/`event.method`.
    const requestPath = event ? new URL(event.req.url).pathname : undefined
    const status = (error as { statusCode?: number }).statusCode ?? 500
    if (status < 500) return

    const err = error as Error
    // errorDetail, not err.message: the message alone is the wrapper's, and
    // the wrapper is usually the least specific thing known about the failure.
    const detail = errorDetail(error)
    logEvent('error', 'server_error', {
      status,
      message: detail,
      stack: err.stack,
      // Never event.path verbatim — see server/utils/log.ts.
      path: pathForLog(requestPath),
      method: event?.req.method,
    })

    await recordOpsEvent(db, {
      kind: 'server_error',
      detail: `${status} ${detail}`,
      path: pathForLog(requestPath),
    })
  })
})
