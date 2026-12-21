// POST /_compute/release?lease=&overloaded=: the compute is over. The body is the payload
// as JSON, or empty when it failed (utils/compute-gate.ts). Only inside the gate's Durable
// Object; on the public Worker it is a 404.

import { z } from 'zod'

import { computeGate } from '../../compute-gate-object'

const query = z.object({ lease: z.string().min(1).max(40), overloaded: z.enum(['0', '1']) })

export default defineEventHandler(async (event) => {
  if (!insideDurableObject(event.req.runtime)) throw createError({ statusCode: 404 })
  const { lease, overloaded } = await getValidatedQuery(event, query.parse)
  const result = await event.req.text()
  await computeGate.release(lease, {
    result: result === '' ? undefined : result,
    overloaded: overloaded === '1',
  })
  return new Response(null, { status: 204 })
})
