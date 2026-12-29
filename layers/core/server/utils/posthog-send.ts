// Posts server-side events to PostHog. Callers hand the promise to waitUntil, so
// recording never delays or fails a response.

const POSTHOG_BATCH_URL = 'https://us.i.posthog.com/batch/'

/** Sends one batch. A refusal or a network error is logged as `unsentKind` and never thrown. */
export async function sendToPostHog(
  apiKey: string,
  batch: PostHogEvent[],
  unsentKind: string,
): Promise<void> {
  try {
    const response = await fetch(POSTHOG_BATCH_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ api_key: apiKey, batch }),
    })
    if (!response.ok) logEvent('warn', unsentKind, { status: response.status })
  } catch (error) {
    logEvent('warn', unsentKind, { error: String(error) })
  }
}
