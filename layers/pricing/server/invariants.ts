// This layer's number invariants, listed in server/registries/number-invariants.ts.

export const pricingInvariants = (): RunnableInvariant[] => [
  invariant({
    id: 'price-read-current',
    rule: 'The read time the home price cards and /prices print is the pages’ newest read: within a day of the payload, and never before a price last changed.',
    read: () => terminalPayload('prices', (ctx) => queryPrices(terminalDb, ctx)),
    broken: (p) => stalePriceReads(p),
  }),
]
