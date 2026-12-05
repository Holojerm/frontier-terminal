// The terminal layer: the shell. What reads several domains at once and so belongs to none.
// Fork-owned, not in layers.lock.json. It uses any layer below it (domains.config.ts) and
// nothing uses it: core and the app root reach it only through server/registries/.
export default defineNuxtConfig({
  $meta: { name: 'terminal' },
})
