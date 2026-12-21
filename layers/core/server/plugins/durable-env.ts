// Gives code running inside a Durable Object the bindings it reads from
// `globalThis.__env__` (layers/core/server/utils/durable-env.ts › adoptDurableEnv
// says why).

export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('request', (event) => adoptDurableEnv(event.req.runtime))
})
