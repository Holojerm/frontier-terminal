// Cron task: re-render the enumerable pages after a deploy or a poll moves the
// payload cache key (layers/core/server/utils/cache-warm.ts says why).
//
// Scheduled every five minutes from nuxt.config.ts (SCHEDULED_TASKS); a tick
// whose (build, stamp) is already warm costs one D1 read and one KV read.

import { serverFetch } from 'nitro/app'

import { THESES } from '../../../../theses/server/theses/registry'

interface CloudflareTaskContext {
  cloudflare?: { env?: unknown; context?: { waitUntil?: (promise: Promise<unknown>) => void } }
}

const task = defineTask({
  meta: {
    name: 'cache:warm',
    description:
      'Render the public pages once per (build, poll stamp) so readers hit a warm KV cache',
  },
  async run({ context }) {
    const config = useRuntimeConfig()
    const cloudflare = (context as CloudflareTaskContext).cloudflare

    const result = await warmCaches(
      {
        store: kv,
        build: config.public.buildSha || 'dev',
        // The key stamp the pages are cached under, so a judge run is warmed too.
        stamp: async () => (await terminalStamps(db)).key,
        // A poll's own warm runs after it releases the lock. If KV still shows
        // the lock then, the next five-minute tick warms instead.
        pollRunning: async () => (await kv.getItem(POLL_LOCK_KEY)) !== null,
        render: async (path) => {
          // The request shape the Worker's fetch handler hands Nitro (the
          // cloudflare preset's augmentReq), so bindings and waitUntil (the
          // deferred KV writes) reach the render and every API call inside it.
          // The render reads the host for absolute URLs; this HTML also lands in
          // the cron's edge cache, where readers are served it.
          const request = Object.assign(
            new Request(new URL(path, config.public.appUrl), {
              headers: { 'x-forwarded-proto': 'https', accept: 'text/html' },
            }),
            {
              runtime: { name: 'cloudflare', cloudflare },
              waitUntil: (promise: Promise<unknown>) => cloudflare?.context?.waitUntil?.(promise),
            },
          )
          const response = await serverFetch(request)
          await response.arrayBuffer()
          return response.status
        },
      },
      warmPaths([...config.publicPages, ...LAB_PAGES, ...thesisPages(THESES)]),
    )

    if (result.status === 'warmed' && result.failed.length > 0) {
      console.warn(JSON.stringify({ kind: 'cache_warm_incomplete', failed: result.failed }))
    }
    return { result }
  },
})

export default withHeartbeat(task)
