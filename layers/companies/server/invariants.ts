// This layer's number invariants, listed in server/registries/number-invariants.ts.

// The default view of /api/call-guidance, shared by the three guidance rules.
const callGuidance = async () =>
  terminalPayload(
    'call-guidance',
    (ctx) => queryCallGuidance(terminalDb, ctx, null),
    await callGuidanceStamp(terminalDb),
  )

export const companiesInvariants = (): RunnableInvariant[] => [
  invariant({
    id: 'guidance-range-readable',
    rule: 'A guided range runs low to high and prints two different figures.',
    read: callGuidance,
    broken: (p) => unreadableGuidanceRanges(p.statements),
  }),
  invariant({
    id: 'guidance-one-figure-per-call',
    rule: 'A call gives one line of one period one guided figure: never the range it replaced beside the new one.',
    read: callGuidance,
    broken: (p) => disagreeingGuidance(p.statements),
  }),
  invariant({
    id: 'guidance-bound-kept',
    rule: 'A guide stated as at least or at most keeps its bound and is never scored as a point.',
    read: callGuidance,
    broken: (p) => pointScoredBounds(p.statements),
  }),
  invariant({
    id: 'capex-headline-every-filer',
    rule: 'The hyperscaler capex total on the home page and /exposure adds every filer listed, in the newest quarter and the one a year before.',
    read: () => terminalPayload('exposure', (ctx) => queryExposure(terminalDb, ctx)),
    broken: (p) => capexHeadlineGaps(p),
  }),
]
