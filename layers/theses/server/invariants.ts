// This layer's number invariants, listed in server/registries/number-invariants.ts.

export const thesesInvariants = (): RunnableInvariant[] => [
  invariant({
    id: 'claim-step-noted',
    rule: 'A claim’s daily series never moves by more than half in a day without a note of what changed in the reading.',
    read: () => terminalPayload('theses', (ctx) => queryTheses(terminalDb, ctx)),
    broken: (p) => unmarkedClaimSteps(p.theses),
  }),
]
