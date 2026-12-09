// This layer's number invariants, listed in server/registries/number-invariants.ts.

import { repeatedForwardCalls } from './signals/forward-checks'

export const signalsInvariants = (): RunnableInvariant[] => [
  invariant({
    id: 'forward-call-per-key',
    rule: 'One forward call per company, metric, period and rule family; the first stands.',
    read: () =>
      terminalPayload(
        'signals',
        (ctx) => querySignals(terminalDb, ctx),
        () => signalsStamp(terminalDb),
      ),
    broken: (p) => repeatedForwardCalls(p.forward_calls),
  }),
]
