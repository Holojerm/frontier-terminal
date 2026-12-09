// This layer's number invariants, listed in server/registries/number-invariants.ts.

export const talentInvariants = (): RunnableInvariant[] => [
  invariant({
    id: 'pay-gap-not-zero',
    rule: 'A posted-pay median has roles behind it, and its change is measured on a reading a week or more before.',
    read: () =>
      terminalPayload(
        'pay',
        () => queryPay(terminalDb),
        () => recipeRunsStamp(terminalDb, PAY_RECIPE_IDS),
      ),
    broken: (p) => emptyPayCells(p.boards),
  }),
]
