// GET /api/token-claims?lab= (layers/companies/server/utils/terminal-token-claims.ts). `lab`
// is cut from the cached payload. `as_of` keeps what was first seen by then.

export default defineEventHandler(async (event) => {
  await rateLimitTerminal(event, { name: 'token-claims', limit: 60, windowSeconds: 60 })
  const { lab } = await getValidatedQuery(event, labQuerySchema.parse)
  const variant = () => tokenClaimsStamp(terminalDb)
  const data = await serveTerminal(
    event,
    'token-claims',
    (ctx) => queryTokenClaims(terminalDb, ctx),
    {
      variant,
      asOf: 'filed',
    },
  )
  return lab ? tokenClaimsForLab(data, lab) : data
})
