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
  invariant({
    id: 'incident-product-counts-from-list',
    rule: 'A status component’s or group’s incident counts are a count of the listed incidents that name it, over its lab’s own window.',
    read: () =>
      terminalPayload(
        'incidents',
        (ctx) => queryIncidents(terminalDb, ctx),
        () => incidentArchiveStamp(terminalDb),
      ),
    broken: (p) => miscountedProducts(p),
  }),
  invariant({
    id: 'incident-components-grouped',
    rule: 'Every component a grouped lab’s status feed names is placed in an API or app group, or is a stated exception.',
    read: () =>
      terminalPayload(
        'incidents',
        (ctx) => queryIncidents(terminalDb, ctx),
        () => incidentArchiveStamp(terminalDb),
      ),
    broken: (p) => ungroupedComponents(p),
  }),
]
