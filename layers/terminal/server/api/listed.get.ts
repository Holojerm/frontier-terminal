// GET /api/listed?lab=: every listed company the site's company tables name, one row per
// ticker (layers/terminal/server/utils/terminal-listed.ts). It joins /api/dependencies,
// /api/suppliers and /api/power-sites. No `as_of`: two of the three have no point-in-time read.

export default defineEventHandler(async (event) => {
  await rateLimitTerminal(event, { name: 'listed', limit: 60, windowSeconds: 60 })
  const { lab } = await getValidatedQuery(event, labQuerySchema.parse)
  const data = await serveTerminal(event, 'listed', (ctx) => queryListed(terminalDb, ctx), {
    variant: await listedVariant(),
  })
  return lab ? listedForLab(data, lab) : data
})
