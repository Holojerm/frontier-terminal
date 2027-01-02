// GET /api/reliability: the feed's own track record for due diligence
// (layers/reliability/server/utils/terminal-reliability.ts). Takes no input; `as_of`
// is refused, since the rollup is kept for the present.

export default defineEventHandler(async (event) => {
  await rateLimitTerminal(event, { name: 'reliability', limit: 60, windowSeconds: 60 })
  return serveTerminal(event, 'reliability')
})
