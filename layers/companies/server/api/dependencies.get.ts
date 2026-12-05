// GET /api/dependencies (layers/companies/server/utils/terminal-dependencies.ts). No
// `as_of`: the prospectus half has no point-in-time read.

export default defineEventHandler(async (event) => {
  await rateLimitTerminal(event, { name: 'dependencies', limit: 60, windowSeconds: 60 })
  return serveTerminal(event, 'dependencies', (ctx) => queryDependencies(terminalDb, ctx))
})
