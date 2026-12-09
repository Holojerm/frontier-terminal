// This layer's number invariants, listed in server/registries/number-invariants.ts.

// /api/alerts with no query: the first page of every tier, under the route's own cache key.
const ALERTS_PAGE = 200

export const alertsInvariants = (): RunnableInvariant[] => [
  invariant({
    id: 'alerts-total-counts-list',
    rule: 'The alerts total counts the alerts the list can show, and the home page’s alert and minor counts add up to it.',
    read: async () => {
      const [page, home] = await Promise.all([
        terminalPayload(
          'alerts',
          (ctx) => queryAlerts(terminalDb, ctx, ALERTS_PAGE, 'all'),
          `all:${ALERTS_PAGE}`,
        ),
        terminalPayload('overview', (ctx) => queryOverview(terminalDb, ctx)),
      ])
      return { page, home }
    },
    broken: (p) => alertTotalGaps(p.page, p.home),
  }),
]
