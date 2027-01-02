// Cron task, every five minutes, and run by each poll when it ends (publishAfterPoll): build
// every payload whose data moved (layers/core/server/utils/publisher.ts), then re-render the
// pages readers opened in the last hour (cache:warm). A tick where nothing moved costs the
// stamps' few single-row reads.
//
// It also keeps a version of each payload that answers `as_of` for every day
// (layers/core/server/utils/payload-versions.ts): the day's first run copies the live set as it
// stood at midnight, and a tick with nothing else to do builds missing ones.
//
// A poll in progress has written half its rows, so a tick leaves the publish to it. So does a
// tick that starts one: both at once ran the Worker out of memory (2026-12-15).

import { isPollInstant } from '#layers/core/server/pipeline/scopes'
import { PAYLOADS } from '#server/registries/payloads'

const COPIED_KEY = 'publish:versions-copied'
const COMPLETE_KEY = 'publish:versions-complete'
const MARKER_TTL_SECONDS = 2 * 86_400
/** Done before the next tick starts, with room for one slow build. */
const BACKFILL_MS = 200_000
const COPY_MS = 120_000

interface RunResult {
  status: PublishOutcome['status'] | 'no-bucket' | 'poll-due' | 'poll-running'
  failed?: string[]
  swept?: number
  versions?: VersionsOutcome | null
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
    const store = unstorageLockStore(kv)
    const today = utcDay(new Date())
    if ((await store.get(COPIED_KEY)) !== today) {
      // A failed copy is built from stored history instead, so it never holds up the publish.
      const copied = await keepVersionsNow('today', COPY_MS).catch((error: unknown) => {
        logEvent('warn', 'versions_copy_failed', { error: String(error) })
        return null
      })
      if (copied?.status !== 'held') await store.put(COPIED_KEY, today, MARKER_TTL_SECONDS)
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
    const swept = await sweepDaily(bucket, store, publishEpoch(), new Date())
    // A poll's own run is heavy enough, and another tick follows. 'held' is that run still going:
    // building versions beside it overloaded D1 (2027-01-02).
    const due =
      payload.afterPoll !== true &&
      result.status !== 'held' &&
      (await store.get(COMPLETE_KEY)) !== completeMark(today)
    const versions = due ? await keepVersionsNow('missing', BACKFILL_MS) : undefined
    if (versions?.status === 'done') {
      await store.put(COMPLETE_KEY, completeMark(today), MARKER_TTL_SECONDS)
    }
    // D1 refusing a build for a moment is logged (versions_kept) and the next tick builds it.
    const broken =
      versions && versions.status !== 'held' ? versions.failed.filter((f) => !isD1Overload(f)) : []
    if (broken.length > 0) {
      await recordOpsEvent(db, { kind: 'payload_build_failed', detail: broken.join('; ') })
    }
    return {
      result: { status: result.status, failed: failed.map((r) => r.name), swept, versions },
    }
  },
})

/** A raised `rev` makes the day's check due again. */
const completeMark = (day: string) =>
  `${day} ${PAYLOADS.flatMap((p) => (p.asOf ? [`${p.name}:${p.asOf.rev}`] : [])).join(' ')}`

export default withHeartbeat(task)
