// GET /api/probes?lab=: the hourly latency probes as a strain reading per lab
// (layers/reliability/server/utils/terminal-probes.ts). `lab` is cut from the cached
// all-lab payload. `as_of` is refused, since each day is dated and nothing here is
// rewritten later.

export default defineEventHandler(async (event) => {
  await rateLimitTerminal(event, { name: 'probes', limit: 60, windowSeconds: 60 })
  const { lab } = await getValidatedQuery(event, labQuerySchema.parse)
  const variant = await probesStamp(terminalDb)
  const data = await serveTerminal(event, 'probes', (ctx) => queryProbes(terminalDb, ctx), {
    variant,
  })
  return lab ? probesForLab(data, lab) : data
})
