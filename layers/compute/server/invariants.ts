// This layer's number invariants, listed in server/registries/number-invariants.ts.

export const computeInvariants = (): RunnableInvariant[] => [
  invariant({
    id: 'power-sites-counted-once',
    rule: 'Each data-center site counts for one lab at most, a site a lab leaves to its owner is in the owner’s megawatts, and every total is the sum of its sites.',
    read: () => publishedPayload('datacenters'),
    broken: (p) => miscountedPowerSites(p),
  }),
]
