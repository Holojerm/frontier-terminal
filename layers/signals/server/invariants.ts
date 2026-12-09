// This layer's number invariants, listed in server/registries/number-invariants.ts.

import { repeatedForwardCalls, sameTitledForwardCalls } from './signals/forward-checks'

export const signalsInvariants = (): RunnableInvariant[] => [
  invariant({
    id: 'forward-call-per-key',
    rule: 'One forward call per company, metric, period and rule family; the first stands, and no two calls on a company print the same title.',
    read: () =>
      terminalPayload(
        'signals',
        (ctx) => querySignals(terminalDb, ctx),
        () => signalsStamp(terminalDb),
      ),
    broken: (p) => [
      ...repeatedForwardCalls(p.forward_calls),
      ...sameTitledForwardCalls(p.forward_calls),
    ],
  }),
]
