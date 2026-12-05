// GET /api/suppliers (layers/companies/server/utils/terminal-suppliers.ts). No `as_of`.

import { suppliersStamp } from '../suppliers/store'

export default defineEventHandler(async (event) => {
  await rateLimitTerminal(event, { name: 'suppliers', limit: 60, windowSeconds: 60 })
  return serveTerminal(event, 'suppliers', () => querySuppliers(terminalDb), {
    variant: await suppliersStamp(terminalDb),
  })
})
