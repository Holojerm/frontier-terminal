// Cron task, every five minutes, and run by each poll when it ends (publishAfterPoll): build
// every payload whose data moved (layers/core/server/utils/publisher.ts), then re-render the
// pages readers opened in the last hour (cache:warm). A tick where nothing moved costs the
// stamps' few single-row reads.
//
// A poll in progress has written half its rows, so a tick leaves the publish to it. So does a
// tick that starts one: both at once ran the Worker out of memory (2026-12-15).

import { isPollInstant } from '#layers/core/server/pipeline/scopes'

interface RunResult {
  status: PublishOutcome['status'] | 'no-bucket' | 'poll-due' | 'poll-running'
  failed?: string[]
  swept?: number
}

const task = defineTask<RunResult>({
  meta: {
    name: 'publish:run',
    description: 'Build every payload whose data moved into R2, then warm the pages that show it',
  },
  async run({ payload, context }): Promise<{ result: RunResult }> {
    if (payload.afterPoll !== true) {
      if (isPollInstant(new Date())) return { result: { status: 'poll-due' } }
      if ((await kv.getItem(POLL_LOCK_KEY)) !== null) return { result: { status: 'poll-running' } }
    }
    const result = await publishNow()
    const bucket = publishBucket()
    if (!result || !bucket) return { result: { status: 'no-bucket' } }

    const failed = 'runs' in result ? result.runs.filter((r) => r.error !== undefined) : []
    if (failed.length > 0) {
      await recordOpsEvent(db, {
        kind: 'payload_build_failed',
        detail: failed.map((r) => `${r.name}: ${r.error}`).join('; '),
      })
    }
    await runTask('cache:warm', { context })
    const swept = await sweepDaily(bucket, unstorageLockStore(kv), publishEpoch(), new Date())
    return { result: { status: result.status, failed: failed.map((r) => r.name), swept } }
  },
})

export default withHeartbeat(task)
