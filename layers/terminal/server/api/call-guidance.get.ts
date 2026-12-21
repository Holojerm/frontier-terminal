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
  const tickers = lab
    ? (await listedTickersFor(event, lab)).filter((t) => CALL_COMPANIES.has(t))
    : []
  const scope: CallScope = lab ? { lab, tickers } : ticker ? { ticker } : null
  // The tie set is in the key: a lab's companies can change within one poll tick.
  const input = lab ? `lab=${lab}:${tickers.join(',')}` : (ticker ?? '')
  return serveTerminal(event, 'call-guidance', (ctx) => queryCallGuidance(terminalDb, ctx, scope), {
    // The stamp is read inside serveTerminal, where a D1 fault falls back to
    // this scope's own last good payload.
    variant: { input, stamp: () => callGuidanceStamp(terminalDb) },
    asOf: 'filed',
  })
})
