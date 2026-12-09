// The rules ops:watch checks against live data each day: the app's composition root for
// number invariants (layers/core/server/utils/number-invariants.ts says why they exist).
// A domain's rules live in its own server/invariants.ts and get one line here.

import { adoptionInvariants } from '#layers/adoption/server/invariants'
import { alertsInvariants } from '#layers/alerts/server/invariants'
import { companiesInvariants } from '#layers/companies/server/invariants'
import { computeInvariants } from '#layers/compute/server/invariants'
import { modelsInvariants } from '#layers/models/server/invariants'
import { pressInvariants } from '#layers/press/server/invariants'
import { pricingInvariants } from '#layers/pricing/server/invariants'
import { reliabilityInvariants } from '#layers/reliability/server/invariants'
import { signalsInvariants } from '#layers/signals/server/invariants'
import { talentInvariants } from '#layers/talent/server/invariants'
import { thesesInvariants } from '#layers/theses/server/invariants'

export const numberInvariants = (): RunnableInvariant[] => [
  ...signalsInvariants(),
  ...companiesInvariants(),
  ...computeInvariants(),
  ...pressInvariants(),
  ...thesesInvariants(),
  ...modelsInvariants(),
  ...pricingInvariants(),
  ...adoptionInvariants(),
  ...talentInvariants(),
  ...reliabilityInvariants(),
  ...alertsInvariants(),
]
