// This layer's number invariants, listed in server/registries/number-invariants.ts.

export const reliabilityInvariants = (): RunnableInvariant[] => [
  invariant({
    id: 'incident-counts-from-list',
    rule: 'A lab’s incident counts are a count of its listed incidents, and a lab with no status feed states why and counts none.',
    read: () =>
      terminalPayload(
        'incidents',
        (ctx) => queryIncidents(terminalDb, ctx),
        () => incidentArchiveStamp(terminalDb),
      ),
    broken: (p) => miscountedIncidents(p),
  }),
]
