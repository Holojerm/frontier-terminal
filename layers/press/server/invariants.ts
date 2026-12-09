// This layer's number invariants, listed in server/registries/number-invariants.ts.

const groundTruth = () =>
  terminalPayload(
    'ground-truth',
    (ctx) => queryGroundTruth(terminalDb, ctx),
    () => reportedStamp(terminalDb),
  )

export const pressInvariants = (): RunnableInvariant[] => [
  invariant({
    id: 'revenue-score-names-period',
    rule: 'The revenue hit rate and median error count only reports that name their period. A report matched by its amount alone is listed as near and left out.',
    read: groundTruth,
    broken: revenueScoreGaps,
  }),
  invariant({
    id: 'deal-reports-add-up',
    rule: 'Every deal report is scored, unsettled, restated, near or open, and the tally counts the reports the list shows.',
    read: groundTruth,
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
