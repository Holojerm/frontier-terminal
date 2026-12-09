// The rules ops:watch checks against live data each day: the app's composition root for
// number invariants (layers/core/server/utils/number-invariants.ts says why they exist).
// A domain's rules live in its own server/invariants.ts and get one line here.

import { companiesInvariants } from '#layers/companies/server/invariants'
import { signalsInvariants } from '#layers/signals/server/invariants'

export const numberInvariants = (): RunnableInvariant[] => [
  ...signalsInvariants(),
  ...companiesInvariants(),
]
