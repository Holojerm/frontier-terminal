// A lab with no row in OpenRouter's daily top 50. The feed names only the day's 50 most-used
// models, folds the rest into one `other` row with no vendor, and drops a model with no
// tokens, so a lab with no row in a period is below that cut: its tokens are unmeasured, not
// zero. It is the "index that scores no model of this lab" case of DESIGN.md › Empty states
// and gaps, so every surface prints `BELOW_CUT_GAP` instead of 0 or 0%.

import type { ProviderId } from '../../../core/shared/types/common'
import { EMPTY, NOT_LOADED, absent, type Gap } from '../../../core/shared/utils/empty-states'

export const belowCut = (provider: ProviderId, tokens: number) =>
  provider !== 'other' && tokens === 0

export const BELOW_CUT_REASON =
  'No model from this lab made OpenRouter’s top 50 in this period. OpenRouter names only its 50 most-used models each day and adds up the rest in one unnamed “other” row.'

/** The stated gap where a below-cut lab's tokens or share would be. */
export const BELOW_CUT_GAP = { title: EMPTY.notDisclosed, reason: BELOW_CUT_REASON } as const

/**
 * Why a lab has no OpenRouter demand share, for every page that prints one: below the top-50
 * cut when the rankings loaded and name no model of its, Not readable when they didn't load
 * or hold no share yet. Null when the lab has a share. `share` is the lab's row in
 * /api/rankings `shares`, which carries one for every lab.
 */
export function demandGap(
  share: { share: number | null; listed: boolean } | null | undefined,
): Gap | null {
  if (!share) return absent('notReadable', NOT_LOADED)
  if (share.share !== null) return null
  return share.listed
    ? absent('notReadable', 'We hold no OpenRouter rankings for this window yet.')
    : absent('notDisclosed', BELOW_CUT_REASON)
}
