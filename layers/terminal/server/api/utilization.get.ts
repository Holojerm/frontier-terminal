// GET /api/utilization: how full the data centers are, as far as free public sources say.
// Read from the thesis recipes (layers/terminal/server/utils/terminal-utilization-query.ts).

export default defineEventHandler(async (event) => {
  await rateLimitTerminal(event, { name: 'utilization', limit: 60, windowSeconds: 60 })
  const variant = () => recipeRunsStamp(terminalDb, UTILIZATION_RECIPES)
  return serveTerminal(event, 'utilization', (ctx) => queryUtilization(terminalDb, ctx), {
    variant,
  })
})
