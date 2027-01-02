// GET /api/credit/raises (layers/credit/server/utils/terminal-raises.ts).

export default defineEventHandler(async (event) => {
  await rateLimitTerminal(event, { name: 'credit-raises', limit: 60, windowSeconds: 60 })
  return serveTerminal(event, 'credit-raises')
})
