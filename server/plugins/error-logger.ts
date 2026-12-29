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
import { kv } from '@nuxthub/kv'

import { isD1Fault, isD1Paused, isDatabaseFault } from '#layers/core/server/utils/d1-fault'
import { errorDetail } from '#layers/core/server/utils/error-detail'
import { faultThrottle, spoolOpsEvent } from '#layers/core/server/utils/ops-spool'

import { pathForLog, logEvent, withoutParams } from '../utils/log'
import { recordOpsEvent } from '../utils/ops'

const reportFault = faultThrottle()

export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('error', async (error, { event }) => {
    const status = (error as { statusCode?: number }).statusCode ?? 500
    if (status < 500) return

    const err = error as Error
    // A pathname has no query string, but pathForLog states the rule here too.
    const path = event ? pathForLog(new URL(event.req.url).pathname) : undefined
    // errorDetail, not err.message: the message alone is the wrapper's, and
    // the wrapper is usually the least specific thing known about the failure.
    // Without the values of a failed query: they can be somebody's words.
    const detail = withoutParams(errorDetail(error))
    const stack = err.stack && withoutParams(err.stack)
    logEvent('error', 'server_error', {
      status,
      message: detail,
      stack,
      // Never the full URL — see server/utils/log.ts.
      path,
      method: event?.req.method,
    })

    // While D1 is failing, a row per failed request is more of the load that broke it, and
    // the insert fails too. One per path and minute goes to KV instead, and ops:watch
    // moves it into the spool.
    if (isD1Paused() || isDatabaseFault(error) || isD1Fault(error)) {
      const due = reportFault(path ?? '')
      if (!due) return
      const held = due.held ? ` (and ${due.held} more since the last report)` : ''
      await spoolOpsEvent(kv, { kind: 'server_error', detail: `${status} ${detail}${held}`, path })
      return
    }

    await recordOpsEvent(db, {
      kind: 'server_error',
      detail: `${status} ${detail}`,
      path,
    })
  })
})
