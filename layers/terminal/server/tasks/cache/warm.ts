// Re-renders the pages readers opened in the last hour, plus the front page, after a deploy or
// a publish moves the HTML cache key (layers/core/server/utils/cache-warm.ts says why, and why
// not every page). publish:run runs it last; on no cron of its own. A run whose (build, stamp)
// is already warm costs one KV read.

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
  async run({ context }) {
    const config = useRuntimeConfig()
    const nitro = useNitroApp()
    const cloudflare = (context as CloudflareTaskContext).cloudflare

    const result = await warmCaches(
      {
        store: kv,
        build: config.public.buildSha || 'dev',
        // Read now, not as this isolate last knew it: it may have just published.
        stamp: async () => {
          forgetPublished()
          return (await publishedSet()).stamp
        },
        render: async (path) => {
          // On the public origin, since the render reads the host for absolute
          // URLs and this HTML also lands in the cron's edge cache, where
          // readers are served it. Shaped like the request the Worker's fetch
          // handler hands Nitro, so bindings and waitUntil (the deferred KV
          // writes) reach the render and every API call inside it.
          const request: PlatformRequest = new Request(new URL(path, config.public.appUrl), {
            headers: { accept: 'text/html' },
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
