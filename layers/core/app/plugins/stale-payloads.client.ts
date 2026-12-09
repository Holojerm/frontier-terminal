// A page reached by a link fetches its data from the browser, where no render
// context lists a last good payload (layers/core/shared/utils/stale-payload.ts).
// So the notice is fed from the response header instead, read off every
// same-origin response here.
//
// Nuxt's useFetch calls the `$fetch` it imports from `#build/fetch`, which was
// created before any plugin ran, so replacing `globalThis.$fetch` changes
// nothing. That `$fetch` looks up `globalThis.fetch` on each call, and so does
// everything else on the page, so wrapping it covers every useFetch and `$fetch`
// with nothing to pass at a call site and nothing for a new page to forget.

export default defineNuxtPlugin((nuxtApp) => {
  const tracker = staleTracker(useState<(string | null)[]>(STALE_PAYLOADS_STATE, () => []))

  const native = globalThis.fetch.bind(globalThis)
  globalThis.fetch = Object.assign(async (...args: Parameters<typeof native>) => {
    const response = await native(...args)
    // 'basic' is a same-origin response: no other host may name a fallback.
    const stale = response.type === 'basic' ? response.headers.get(STALE_PAYLOAD_HEADER) : null
    if (stale !== null) tracker.note(staleHeaderAsOf(stale))
    return response
  }, globalThis.fetch)

  // A change of query or hash keeps the page, and its notice with it. The
  // first navigation is the hydration of a server render, whose list arrived
  // in the payload.
  useRouter().beforeEach((to, from) => {
    if (!nuxtApp.isHydrating && to.path !== from.path) tracker.begin()
  })

  return { provide: { staleTracker: tracker } }
})
