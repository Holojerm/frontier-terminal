// The reliability layer: capacity strain and the feed's own record. Fork-owned (not in
// layers.lock.json). Builds on core and reads pricing's class map (domains.config.ts);
// registers through the app's server/registries/ and server/db/schema.ts.
export default defineNuxtConfig({
  $meta: { name: 'reliability' },
})
