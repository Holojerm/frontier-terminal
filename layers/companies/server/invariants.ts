// This layer's number invariants, listed in server/registries/number-invariants.ts.

export const companiesInvariants = (): RunnableInvariant[] => [
  invariant({
    id: 'guidance-range-readable',
    rule: 'A guided range runs low to high and prints two different figures.',
    read: async () =>
      terminalPayload(
        'call-guidance',
        (ctx) => queryCallGuidance(terminalDb, ctx, null),
        await callGuidanceStamp(terminalDb),
      ),
    broken: (p) => unreadableGuidanceRanges(p.statements),
  }),
]
