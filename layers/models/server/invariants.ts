// This layer's number invariants, listed in server/registries/number-invariants.ts.

export const modelsInvariants = (): RunnableInvariant[] => [
  invariant({
    id: 'release-price-at-launch',
    rule: 'A release lists the price in force the day the SKU was first seen, not one it moved to later.',
    read: async () => {
      const [releases, prices] = await Promise.all([
        terminalPayload('releases', (ctx) => queryReleases(terminalDb, ctx)),
        terminalPayload('prices', (ctx) => queryPrices(terminalDb, ctx)),
      ])
      return { releases: releases.rows, prices: prices.rows }
    },
    broken: (p) => releasesAtLaterPrice(p.releases, p.prices),
  }),
]
