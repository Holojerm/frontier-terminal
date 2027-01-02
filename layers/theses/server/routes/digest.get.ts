// GET /digest: this week's thesis digest as a page, so a reader can see the
// email before subscribing (the subscriber copy, without an unsubscribe link).
// 404s with the rest of the feature until Resend is set up.

export default defineEventHandler(async (event) => {
  requireSubscribe(event)
  await rateLimit(event, { name: 'digest-sample', limit: 30, windowSeconds: 60, exact: false })
  // Published like a payload (server/registries/payloads.ts): building it reads every thesis.
  const { html } = await (await publishedSet()).payload('digest-sample')
  setResponseHeaders(event, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'public, max-age=300',
    'X-Robots-Tag': 'noindex',
  })
  return html
})
