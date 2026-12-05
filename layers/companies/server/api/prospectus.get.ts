// GET /api/prospectus: what each lab's own registration filings print beyond revenue.
// Empty `issuers` until a lab files.

export default defineEventHandler(async (event) => {
  await rateLimitTerminal(event, { name: 'prospectus', limit: 60, windowSeconds: 60 })
  return serveTerminal(event, 'prospectus', (ctx) => queryProspectus(terminalDb, ctx))
})
