// Checks behind this layer's number invariants (layers/adoption/server/invariants.ts): pure
// functions over the served payload, one line per row that breaks the rule.

import type { ProviderShare } from '../types/rankings'

type Share = Pick<
  ProviderShare,
  'provider' | 'listed' | 'tokens' | 'share' | 'prior_share' | 'delta_pp'
>

/**
 * Token shares where a zero stands in for a gap. A lab with no model in OpenRouter's top 50
 * is unmeasured (`listed` false): it has no share and no change, and its `tokens` 0 is never
 * shown. A listed lab has tokens, so a 0 or a missing share there is a reading that failed.
 */
export function zeroedShares(shares: readonly Share[]): string[] {
  const out: string[] = []
  for (const s of shares) {
    if (s.listed && (!(s.tokens > 0) || s.share === null || s.share <= 0)) {
      out.push(`${s.provider}: listed, with ${s.tokens} tokens and a share of ${s.share}`)
    }
    if (!s.listed && (s.share !== null || s.delta_pp !== null || s.tokens !== 0)) {
      out.push(
        `${s.provider}: not in the top 50, yet states ${s.tokens} tokens, share ${s.share}, change ${s.delta_pp}`,
      )
    }
    if (s.delta_pp !== null && (s.share === null || s.prior_share === null)) {
      out.push(`${s.provider}: a change of ${s.delta_pp} points with one side missing`)
    }
  }
  return out
}
