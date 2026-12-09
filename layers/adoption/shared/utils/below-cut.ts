// A lab with no row in OpenRouter's daily top 50. The feed names only the day's 50 most-used
// models, folds the rest into one `other` row with no vendor, and drops a model with no
// tokens, so a lab with no row in a period is below that cut: its tokens are unmeasured, not
// zero. It is the "index that scores no model of this lab" case of DESIGN.md › Empty states
// and gaps, so every surface prints `BELOW_CUT_GAP` instead of 0 or 0%.

import type { ProviderId } from '../../../core/shared/types/common'
import { EMPTY } from '../../../core/shared/utils/empty-states'

export const belowCut = (provider: ProviderId, tokens: number) =>
  provider !== 'other' && tokens === 0

export const BELOW_CUT_REASON =
  'No model from this lab made OpenRouter’s top 50 in this period. OpenRouter names only its 50 most-used models each day and adds up the rest in one unnamed “other” row.'

/** The stated gap where a below-cut lab's tokens or share would be. */
export const BELOW_CUT_GAP = { title: EMPTY.notDisclosed, reason: BELOW_CUT_REASON } as const
