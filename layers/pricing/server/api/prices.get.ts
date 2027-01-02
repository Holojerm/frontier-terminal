// GET /api/prices: the catalog and the like-for-like matrix. `as_of` rebuilds the catalog
// from the change log as it stood then; before our first snapshot, from the Internet Archive
// backfill (terminal-price-archive.ts).

export default defineEventHandler(async (event) => {
  await rateLimitTerminal(event, { name: 'prices', limit: 60, windowSeconds: 60 })
  return serveTerminal(event, 'prices', {
    asOf: { mode: 'pricing', query: (ctx) => queryPrices(terminalDb, ctx) },
  })
})
