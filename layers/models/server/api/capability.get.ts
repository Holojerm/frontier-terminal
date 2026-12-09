// GET /api/capability?lab= — each tracked lab's models on Epoch's Capabilities
// Index, with the gap to the closed frontier on each one's release day
// (layers/models/server/utils/terminal-capability.ts). `lab` keeps one lab's rows
// and summary, cut from the cached all-lab payload; the frontier lines stay whole.
// `as_of` is refused: Epoch refits past scores, and only the newest file is read.

import { EPOCH_ECI } from '../recipes/epoch-eci'

export default defineEventHandler(async (event) => {
  await rateLimitTerminal(event, { name: 'capability', limit: 60, windowSeconds: 60 })
  const { lab } = await getValidatedQuery(event, labQuerySchema.parse)
  const variant = () => recipeRunsStamp(terminalDb, [EPOCH_ECI.id])
  const data = await serveTerminal(event, 'capability', (ctx) => queryCapability(terminalDb, ctx), {
    variant,
  })
  return lab ? capabilityForLab(data, lab) : data
})
