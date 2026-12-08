// A lab with no row in OpenRouter's daily top 50. The feed names only the day's 50 most-used
// models, folds the rest into one `other` row with no vendor, and drops a model with no
// tokens, so a lab with no row in a period is below that cut: its tokens are unmeasured, not
// zero, and every surface says so rather than printing 0 or 0%.

import type { ProviderId } from '../../../core/shared/types/common'

export const belowCut = (provider: ProviderId, tokens: number) =>
  provider !== 'other' && tokens === 0

export const BELOW_CUT = 'Not in OpenRouter’s top 50'

export const BELOW_CUT_REASON =
  'OpenRouter lists only the 50 most-used models each day and adds up the rest in one “other” row without naming the lab, so we can’t measure this lab’s tokens.'
