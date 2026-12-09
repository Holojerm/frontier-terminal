// This layer's number invariants, listed in server/registries/number-invariants.ts.

export const adoptionInvariants = (): RunnableInvariant[] => [
  invariant({
    id: 'token-share-gap-not-zero',
    rule: 'A lab outside OpenRouter’s top 50 states no share or change, and a listed lab’s tokens and share are above zero.',
    read: () => terminalPayload('rankings', (ctx) => queryRankings(terminalDb, ctx)),
    broken: (p) => zeroedShares(p.shares),
  }),
]
