// Marks a render whose data request failed, or was answered with a route's last
// good payload, so the HTML cache and the cache warm never keep it
// (layers/core/shared/utils/degraded-render.ts says why). Read from Nuxt's own
// record of every useFetch and useAsyncData on the page, and from the list the
// payload routes add to, so a new page needs nothing: no flag to pass, no prop
// to forget.

export default defineNuxtPlugin((nuxtApp) => {
  const degraded = useResponseHeader(DEGRADED_HEADER)
  // Set before the page's first request, which is handed this context.
  const stale: (string | null)[] = []
  const event = useRequestEvent()
  if (event) event.context[STALE_PAYLOADS_CONTEXT] = stale
  // After the render, when every request the page awaited has settled, and
  // before Nuxt builds the response from the event's headers.
  nuxtApp.hook('app:rendered', () => {
    if (isDegradedRender(nuxtApp.payload._errors)) degraded.value = DEGRADED_FAILED
    else if (stale.length > 0) degraded.value = DEGRADED_STALE
  })
})
