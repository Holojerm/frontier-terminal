// Records each page an AI assistant loads (utils/assistant-fetch.ts). A response
// hook, because it sees every answer the Worker gives: a page from the HTML cache,
// a fresh render, a 429 and a 404. Off when there is no PostHog key, and in dev.

export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('response', (response, event) => {
    // A render's own API calls copy the reader's headers; only the page counts.
    if (import.meta.dev || isInProcess(event as never)) return
    const recorded = assistantFetchEvent({
      method: event.req.method,
      pathname: new URL(event.req.url).pathname,
      userAgent: event.req.headers.get('user-agent'),
      status: response.status,
      contentType: response.headers.get('content-type'),
      cf: (event.req as { cf?: unknown }).cf,
      at: Date.now(),
      id: crypto.randomUUID(),
    })
    if (!recorded) return
    const apiKey = useRuntimeConfig().public.posthogKey
    if (!apiKey) return
    event.req.waitUntil?.(sendToPostHog(apiKey, [recorded], 'assistant_fetch_unsent'))
  })
})
