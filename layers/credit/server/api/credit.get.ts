// GET /api/credit (layers/credit/server/utils/terminal-credit.ts).

export default defineEventHandler(async (event) => {
  await rateLimitTerminal(event, { name: 'credit', limit: 60, windowSeconds: 60 })
  return serveTerminal(event, 'credit')
})
