// Runs before any handler, so an API route called by a page render has the bindings and
// the waitUntil it would have if a browser had called it (utils/in-process.ts).

export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('request', (event) => inheritPlatform(event as never))
})
