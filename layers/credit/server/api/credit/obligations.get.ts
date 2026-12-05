// GET /api/credit/obligations (layers/credit/server/utils/terminal-obligations.ts).

export default defineEventHandler(async (event) => {
  await rateLimitTerminal(event, { name: 'credit-obligations', limit: 60, windowSeconds: 60 })
  const variant = await obligationsStamp(terminalDb)
  return serveTerminal(event, 'credit-obligations', () => queryObligations(terminalDb), {
    variant,
  })
})
