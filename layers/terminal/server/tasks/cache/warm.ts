// Cron task: re-render the pages readers opened in the last hour, plus the
// front page, after a deploy or a poll moves the payload cache key
// (layers/core/server/utils/cache-warm.ts says why, and why not every page).
//
// Scheduled every five minutes from nuxt.config.ts (SCHEDULED_TASKS); a tick
// whose (build, stamp) is already warm costs one D1 read and one KV read. The
// half-hour ticks leave the warm to the poll they start, which asks for it when
// it ends (warmAfterPoll); if that poll dies, the next tick warms.

import { isPollInstant } from '#layers/core/server/pipeline/scopes'
import { THESES } from '../../../../theses/server/theses/registry'

interface CloudflareTaskContext {
  cloudflare?: {
    env: Record<string, unknown>
    context: { waitUntil(promise: Promise<unknown>): void }
  }
}

/** The fields the Worker's fetch handler adds to the request it hands Nitro. */
type PlatformRequest = Request & {
  runtime?: { name: string; cloudflare?: CloudflareTaskContext['cloudflare'] }
  waitUntil?: (promise: Promise<unknown>) => void
}

const task = defineTask({
  meta: {
    name: 'cache:warm',
    description:
      'Render the pages readers opened in the last hour once per (build, poll stamp) so they hit a warm KV cache',
  },
  async run({ payload, context }) {
    const config = useRuntimeConfig()
    const nitro = useNitroApp()
    const cloudflare = (context as CloudflareTaskContext).cloudflare

    const result = await warmCaches(
      {
        store: kv,
        build: config.public.buildSha || 'dev',
        // The key stamp the pages are cached under, so a judge run is warmed too.
        // Read now, and by the renders again: this isolate may have just run the poll.
        stamp: async () => {
          forgetStamps()
          return (await terminalStamps(db)).key
        },
        pollDue: payload.afterPoll !== true && isPollInstant(new Date()),
        // A poll's own warm runs after it releases the lock. If KV still shows
        // the lock then, the next five-minute tick warms instead.
        pollRunning: async () => (await kv.getItem(POLL_LOCK_KEY)) !== null,
        render: async (path) => {
          // On the public origin, since the render reads the host for absolute
          // URLs and this HTML also lands in the cron's edge cache, where
          // readers are served it. Shaped like the request the Worker's fetch
          // handler hands Nitro, so bindings and waitUntil (the deferred KV
          // writes) reach the render and every API call inside it.
          const request: PlatformRequest = new Request(new URL(path, config.public.appUrl), {
            // Every payload computed for this stamp, never the previous one standing in.
            headers: { accept: 'text/html', [WARM_RENDER_HEADER]: '1' },
          })
          request.runtime = { name: 'cloudflare', cloudflare }
          request.waitUntil = (promise) => cloudflare?.context.waitUntil(promise)
          const response = await nitro.fetch(request)
          await response.arrayBuffer()
          return warmedStatus(response)
        },
      },
      async () =>
        demandedPaths(
          warmPaths([...config.publicPages, ...LAB_PAGES, ...thesisPages(THESES)]),
          demandFromKeys(await kv.keys(WARM_DEMAND_PREFIX)),
        ),
    )

    if (result.status === 'warmed' && result.failed.length > 0) {
      console.warn(JSON.stringify({ kind: 'cache_warm_incomplete', failed: result.failed }))
    }
    return { result }
  },
})

export default withHeartbeat(task)
