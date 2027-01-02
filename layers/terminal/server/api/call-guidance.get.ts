// GET /api/call-guidance?ticker=&lab=: earnings-call guidance, each figure scored against
// the 10-Q or 10-K that later filed it. `lab` narrows to the call companies /api/listed?lab=
// ties to that lab (terminal-listed-ties.ts). The query is companies'; the route is the
// shell's because the ties are.

import { z } from 'zod'

import { CALL_COMPANIES, CALL_TICKERS } from '#layers/companies/server/calls/curated'

const query = labQuerySchema
  .extend({ ticker: z.enum(CALL_TICKERS as [string, ...string[]]).optional() })
  .refine((q) => !(q.ticker && q.lab), { message: 'Pass ticker or lab, not both.' })

export default defineEventHandler(async (event) => {
  await rateLimitTerminal(event, { name: 'call-guidance', limit: 60, windowSeconds: 60 })
  const { ticker, lab } = await getValidatedQuery(event, query.parse)
  const scope: CallScope = lab
    ? { lab, tickers: await callTickersFor(lab) }
    : ticker
      ? { ticker }
      : null
  return serveTerminal(event, 'call-guidance', {
    read: async (set) => scopeCallGuidance(await set.payload('call-guidance'), scope),
    asOf: {
      mode: 'filed',
      query: (ctx) => queryCallGuidance(terminalDb, ctx, scope),
      variant: JSON.stringify(scope),
    },
  })
})

/** The tied companies whose calls we read. */
async function callTickersFor(lab: LabId): Promise<string[]> {
  return (await listedTickersFor(lab)).filter((t) => CALL_COMPANIES.has(t))
}
