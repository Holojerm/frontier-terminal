// GET /api/revenue: disclosed revenue per lab, primary source only. `as_of` shows the facts
// the store held then, superseded as of then.

export default defineEventHandler(async (event) => {
  await rateLimitTerminal(event, { name: 'revenue', limit: 60, windowSeconds: 60 })
  return serveTerminal(event, 'revenue', {
    asOf: { mode: 'snapshot', query: (ctx) => queryRevenue(terminalDb, ctx) },
  })
})
