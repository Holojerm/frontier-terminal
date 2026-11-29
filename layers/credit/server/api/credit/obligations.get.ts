// GET /api/credit/obligations: what the companies behind the AI build have signed for but
// keep off their balance sheets (leases not yet started, guarantees, residual value
// guarantees, backstops, and the most they could lose in entities they don't consolidate),
// each figure from the company's own 10-Q, 10-K or 20-F with its words
// (layers/credit/server/utils/terminal-obligations.ts).

export default defineEventHandler(async (event) => {
  await rateLimitTerminal(event, { name: 'credit-obligations', limit: 60, windowSeconds: 60 })
  const variant = await obligationsStamp(terminalDb)
  return serveTerminal(event, 'credit-obligations', () => queryObligations(terminalDb), {
    variant,
  })
})
