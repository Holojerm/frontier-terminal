// Marks a render whose data request failed, so the HTML cache and the cache warm
// never keep it (layers/core/shared/utils/degraded-render.ts says why). Read
// from Nuxt's own record of every useFetch and useAsyncData on the page, so a
// new page needs nothing: no flag to pass, no prop to forget.

export default defineNuxtPlugin((nuxtApp) => {
  const degraded = useResponseHeader(DEGRADED_HEADER)
  // After the render, when every request the page awaited has settled, and
  // before Nuxt builds the response from the event's headers.
  nuxtApp.hook('app:rendered', () => {
    if (isDegradedRender(nuxtApp.payload._errors)) degraded.value = '1'
  })
})
