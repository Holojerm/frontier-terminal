// When the hand-read token claims (curated/token-claims.json) were last read at their
// pages, as a freshness check the shell runs with the others
// (layers/terminal/server/utils/terminal-freshness.ts).

import curated from '../curated/token-claims.json'

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * The companies in the file post a new total every one to four months, on their own
 * blogs, and nothing tells us when one does. Half a quarter unread means the newest
 * figure on /rankings has probably been passed by one we don't hold.
 */
export const TOKEN_CLAIMS_REREAD_MS = 45 * DAY_MS

export const tokenClaimsCheckOf = (claims: readonly { read_at: string }[]): FreshnessCheck =>
  handReadCheck({
    key: 'token-claims',
    label: 'The hand-read token claims (layers/companies/server/curated/token-claims.json)',
    kind: 'token_claims_stale',
    maxAgeMs: TOKEN_CLAIMS_REREAD_MS,
    path: '/api/token-claims',
    reads: claims.map((c) => c.read_at),
  })

export const tokenClaimsCheck = tokenClaimsCheckOf(curated.claims)
