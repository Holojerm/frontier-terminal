// Cron task: publish every payload whose data moved (layers/core/server/utils/publisher.ts),
// then compare the files with the live routes (publish-shadow.ts). In shadow: nothing reads
// the files yet, so it runs hourly and only its log lines matter.

interface CloudflareTaskContext {
  cloudflare?: {
    env: Record<string, unknown>
    context: { waitUntil(promise: Promise<unknown>): void }
  }
}

interface RunResult {
  status: PublishOutcome['status'] | 'no-bucket'
  compared?: number
}

const task = defineTask<RunResult>({
  meta: {
    name: 'publish:run',
    description: 'Build every payload whose data moved into R2 and compare it with the live routes',
  },
  async run({ context }): Promise<{ result: RunResult }> {
    const result = await publishNow()
    if (!result) return { result: { status: 'no-bucket' } }
    // `current` is compared too: the deploy may have published this set, unseen by this task.
    if (result.status === 'held' || result.status === 'superseded') {
      return { result: { status: result.status } }
    }

    const bucket = publishBucket()!
    const epoch = publishEpoch()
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
    return { result: { status: result.status, compared: shadow.compared } }
  },
})

export default withHeartbeat(task)
