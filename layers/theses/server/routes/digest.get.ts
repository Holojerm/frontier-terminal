// GET /digest: this week's thesis digest as a page, so a reader can see the
// email before subscribing (the subscriber copy, without an unsubscribe link).
// 404s with the rest of the feature until Resend is set up.

import { buildThesisDigest } from '../theses/digest'

export default defineEventHandler(async (event) => {
  const cfg = requireSubscribe(event)
  await rateLimit(event, { name: 'digest-sample', limit: 20, windowSeconds: 60 })
  // Built once per data stamp and cached like a payload: it reads every thesis.
  const { html } = await terminalPayload(
    'digest-sample',
    async () => {
      const digest = buildThesisDigest({
        ...(await loadDigestInput(new Date())),
        appName: cfg.appName,
        appUrl: cfg.appUrl,
        audience: 'public',
      })
      return { html: digest.html }
    },
    '',
    requestOptions(event),
  )
  setResponseHeaders(event, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'public, max-age=300',
    'X-Robots-Tag': 'noindex',
  })
  return html
})
