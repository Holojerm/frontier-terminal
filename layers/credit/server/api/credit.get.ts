// GET /api/credit: what the market charged the companies behind the AI build for new debt,
// each deal from the company's own SEC filing (a pricing term sheet, or an 8-K for notes
// sold to institutions), with the market median by rating from every issuer's term sheets
// (layers/credit/server/utils/terminal-credit.ts).

export default defineEventHandler(async (event) => {
  await rateLimitTerminal(event, { name: 'credit', limit: 60, windowSeconds: 60 })
  const variant = await creditStamp(terminalDb)
  return serveTerminal(event, 'credit', () => queryCredit(terminalDb), { variant })
})
