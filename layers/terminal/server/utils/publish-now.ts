// The publisher with this app's payloads and bindings: what the cron task and the deploy's
// request (api/publish.post.ts) both run.

import sourcesYaml from 'raw:~~/sources.yaml'

import { PAYLOADS } from '#server/registries/payloads'

/** Publishes what has moved, logged as `published`; null where there is no R2 (`nuxt dev`). */
export async function publishNow(): Promise<PublishOutcome | null> {
  const bucket = publishBucket()
  if (!bucket) return null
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
  if (result.status === 'published') {
    const { runs, ms } = result
    logEvent('info', 'published', {
      epoch,
      ms,
      payloads: runs.length,
      stored: runs.reduce((n, r) => n + r.stored, 0),
      bytes: runs.reduce((n, r) => n + r.bytes, 0),
      runs,
    })
  }
  return result
}
