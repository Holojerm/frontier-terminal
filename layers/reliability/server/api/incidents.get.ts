// GET /api/incidents: status-page incidents per provider, live and from the
// Internet Archive's copies of each feed before the live lanes began.

export default defineEventHandler(async (event) => {
  await rateLimitTerminal(event, { name: 'incidents', limit: 60, windowSeconds: 60 })
  return serveTerminal(event, 'incidents')
})
