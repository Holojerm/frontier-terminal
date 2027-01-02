// Cron task: publish every payload whose data moved (layers/core/server/utils/publisher.ts),
// then compare the files with the live routes (publish-shadow.ts). In shadow: nothing reads
// the files yet, so it runs hourly and only its log lines matter.

import sourcesYaml from 'raw:~~/sources.yaml'

import { PAYLOADS } from '#server/registries/payloads'

interface CloudflareTaskContext {
  cloudflare?: {
    env: Record<string, unknown>
    context: { waitUntil(promise: Promise<unknown>): void }
  }
}

interface RunResult {
  status: PublishOutcome['status'] | 'no-bucket'
  ms?: number
  compared?: number
}

const task = defineTask<RunResult>({
  meta: {
    name: 'publish:run',
    description: 'Build every payload whose data moved into R2 and compare it with the live routes',
  },
  async run({ context }): Promise<{ result: RunResult }> {
    const bucket = publishBucket()
    if (!bucket) return { result: { status: 'no-bucket' } }
    const epoch = publishEpoch()
    const result = await publish({
      db,
      bucket,
      lock: unstorageLockStore(kv),
      epoch,
      sourcesYaml,
      payloads: PAYLOADS,
      now: () => new Date(),
    })
    if (result.status !== 'published') return { result: { status: result.status } }
    const { runs, ms } = result
    logEvent('info', 'published', {
      epoch,
      ms,
      payloads: runs.length,
      stored: runs.reduce((n, r) => n + r.stored, 0),
      bytes: runs.reduce((n, r) => n + r.bytes, 0),
      runs,
    })

    const config = useRuntimeConfig()
    const nitro = useNitroApp()
    const cloudflare = (context as CloudflareTaskContext).cloudflare
    const stored = await readManifest(bucket, epoch)
    const shadow = await shadowCheck(bucket, stored!.manifest, async (path) => {
      const request = Object.assign(new Request(new URL(path, config.public.appUrl)), {
        runtime: { name: 'cloudflare', cloudflare },
        waitUntil: (promise: Promise<unknown>) => cloudflare?.context.waitUntil(promise),
      })
      const response = await nitro.fetch(request)
      return { status: response.status, body: await response.json() }
    })
    logEvent(shadow.differ.length ? 'warn' : 'info', 'publish_shadow', { epoch, ...shadow })
    return { result: { status: result.status, ms, compared: shadow.compared } }
  },
})

export default withHeartbeat(task)
