// Gives code running inside the probe Durable Object the bindings it reads from
// `globalThis.__env__` (layers/reliability/server/pipeline/probes/placement.ts ›
// adoptDurableEnv says why).

import { adoptDurableEnv } from '../pipeline/probes/placement'

export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('request', (event) => adoptDurableEnv(event.req.runtime))
})
