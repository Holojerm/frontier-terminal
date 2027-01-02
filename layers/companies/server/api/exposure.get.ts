// GET /api/exposure (layers/companies/server/utils/terminal-exposure.ts). `as_of` keeps the
// facts filed before that day.

export default defineEventHandler(async (event) => {
  await rateLimitTerminal(event, { name: 'exposure', limit: 60, windowSeconds: 60 })
  return serveTerminal(event, 'exposure', {
    asOf: { mode: 'filed', query: (ctx) => queryExposure(terminalDb, ctx) },
  })
})
