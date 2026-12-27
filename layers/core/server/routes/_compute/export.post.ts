// POST /_compute/export: ask to read one page of an /export file, answered once a slot is
// free or the wait is over (utils/compute-gate.ts). Released like a compute, at
// /_compute/release. Only inside the gate's Durable Object; on the public Worker it is a 404.

import { computeGate } from '../../compute-gate-object'

export default defineEventHandler(async (event) => {
  if (!insideDurableObject(event.req.runtime)) throw createError({ statusCode: 404 })
  return grantResponse(await computeGate.acquireExport())
})
