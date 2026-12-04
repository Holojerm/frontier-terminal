// Bearer check for /api/gdelt/* and /api/relay/*: the Mac mini's jobs (the
// GDELT side of the track record, scripts/gdelt-search.ts, and the relay,
// scripts/relay-fetch.ts) present NUXT_GDELT_TOKEN, also held as the
// repository secret GDELT_TOKEN for the manual Actions fallback. Checked by the
// fleet bearer's function (constant-time SHA-256 compare, 32-character floor,
// so a short token logs `fleet_token_too_short`). 404 when no token is
// configured, so a Worker without the jobs advertises nothing; 401 on a missing
// or wrong one.

import type { H3Event } from 'nitro/h3'

export type GdeltAuthVerdict = { ok: true } | { ok: false; status: 401 | 404 }

/** Pure: the verdict for a request header against the configured token. */
export async function verifyGdeltToken(
  authorization: string | null | undefined,
  token: string | undefined,
): Promise<GdeltAuthVerdict> {
  const verdict = await verifyFleetToken(authorization, { current: token })
  if (verdict === 'ok') return { ok: true }
  return { ok: false, status: verdict === 'unconfigured' ? 404 : 401 }
}

export async function requireGdeltToken(event: H3Event): Promise<void> {
  const verdict = await verifyGdeltToken(
    getRequestHeader(event, 'authorization'),
    useRuntimeConfig(event).gdeltToken,
  )
  if (verdict.ok) return
  if (verdict.status === 401) setResponseHeader(event, 'WWW-Authenticate', 'Bearer')
  throw createError({
    statusCode: verdict.status,
    message: verdict.status === 404 ? 'Not found' : 'Unauthorized',
  })
}
