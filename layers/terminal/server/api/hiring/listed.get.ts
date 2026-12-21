// GET /api/hiring/listed?lab=: open roles on the job boards of the listed companies around
// the labs. `lab` keeps the boards of the companies /api/listed?lab= ties to that lab
// (terminal-listed-ties.ts), cut from the cached all-board payload. The query is talent's;
// the route is the shell's because the ties are.

import { listedHiringStamp, queryListedHiring } from '#layers/talent/server/listed-hiring/query'

export default defineEventHandler(async (event) => {
  await rateLimitTerminal(event, { name: 'hiring-listed', limit: 60, windowSeconds: 60 })
  const { lab } = await getValidatedQuery(event, labQuerySchema.parse)
  const variant = () => listedHiringStamp(terminalDb)
  const data = await serveTerminal(event, 'hiring-listed', () => queryListedHiring(terminalDb), {
    variant,
  })
  return lab ? listedHiringForTickers(data, await listedTickersFor(event, lab)) : data
})
