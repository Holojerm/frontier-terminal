// This layer's number invariants, listed in server/registries/number-invariants.ts.

export const pressInvariants = (): RunnableInvariant[] => [
  invariant({
    id: 'deal-reports-add-up',
    rule: 'Every deal report is scored, unsettled, restated or open, and the tally counts the reports the list shows.',
    read: async () =>
      terminalPayload(
        'ground-truth',
        (ctx) => queryGroundTruth(terminalDb, ctx),
        await reportedStamp(terminalDb),
      ),
    broken: (p) => dealCountGaps(p.deals),
  }),
  invariant({
    id: 'reported-range-near-median',
    rule: 'A range of press reports holds its median and stays within four times of it at either end.',
    read: () =>
      terminalPayload(
        'reported',
        (ctx) => queryReported(terminalDb, ctx),
        () => reportedStamp(terminalDb),
      ),
    broken: (p) => wideReportedRanges(p.series, RANGE_BAND),
  }),
]
