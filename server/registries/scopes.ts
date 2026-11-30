// Which domain's sources ride which poll tick, in the order the tick polls
// them: the app's composition root for scopes. The policy (what each tick is,
// and that the survey takes everything the fast, careers and filings ticks
// leave) is core's (layers/core/server/pipeline/scopes.ts). A scope with no
// entry polls nothing of its own; the survey has none.

import type { PollScope } from '#layers/core/server/utils/contracts'
import type { ScopeEntry } from '#layers/core/server/pipeline/scopes'
import { ADOPTION_SIX_HOURLY } from '#layers/adoption/server/pipeline/scopes'
import {
  LAUNCH_SCOPE,
  PRICING_FAST_SCOPE,
  PRICING_SIX_HOURLY,
} from '#layers/pricing/server/pipeline/scopes'
import { STATUS_SCOPE } from '#layers/reliability/server/pipeline/scopes'
import { CAREERS_SCOPE } from '#layers/talent/server/pipeline/scopes'
import {
  COMPANIES_SIX_HOURLY,
  EDGAR_SCOPE,
  FILINGS_SCOPE,
} from '#layers/companies/server/pipeline/scopes'

export const SCOPE_ENTRIES: Partial<Record<PollScope, readonly ScopeEntry[]>> = {
  edgar: [EDGAR_SCOPE, LAUNCH_SCOPE],
  fast: [STATUS_SCOPE, PRICING_FAST_SCOPE],
  careers: [CAREERS_SCOPE],
  filings: [FILINGS_SCOPE],
}

/** The survey's sources that ride only its six-hourly ticks (00/06/12/18 UTC). */
export const SIX_HOURLY_ENTRIES: readonly ScopeEntry[] = [
  ADOPTION_SIX_HOURLY,
  PRICING_SIX_HOURLY,
  COMPANIES_SIX_HOURLY,
]
