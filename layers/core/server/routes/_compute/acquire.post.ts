// POST /_compute/acquire?key=&background=: ask to compute a payload, answered once it may
// start, somebody else's result is ready, or the wait is over (utils/compute-gate.ts).
// Only inside the gate's Durable Object; on the public Worker it is a 404.

import { z } from 'zod'

import { computeGate } from '../../compute-gate-object'

const query = z.object({ key: z.string().min(1).max(600), background: z.enum(['0', '1']) })

export default defineEventHandler(async (event) => {
  if (!insideDurableObject(event.req.runtime)) throw createError({ statusCode: 404 })
  const { key, background } = await getValidatedQuery(event, query.parse)
  return grantResponse(await computeGate.acquire(key, background === '1'))
})
