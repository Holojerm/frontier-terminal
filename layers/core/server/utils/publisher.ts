// The publisher: rebuilds the payloads a write can have moved and swaps the manifest
// (published.ts says what a reader sees of it).
//
// One payload at a time, so a run never puts more on D1 than one payload's own reads, and one
// run at a time, on a KV lease. KV is eventually consistent, so two runs can still overlap; the
// manifest is then replaced only if it is the one this run started from, and the slower run's
// work is dropped.
//
// What can have moved is what moves the payload's stamp: the terminal stamp (every poll, the
// judge, alerts, readings) and the payload's own. A payload whose build throws keeps its last
// good files and says so, and is tried again next run.

import type { PipelineDb } from './pipeline-store'

/** One payload, or one family of them, as the registry lists it (server/registries/payloads.ts). */
export interface Publishable {
  name: string
  /** Moves with writes the terminal stamp does not see. */
  stamp?: (db: PipelineDb) => Promise<string>
  /** True when `stamp` alone says whether it moved: a poll does not rebuild it. */
  ownStampOnly?: boolean
  /** Its files by key; a payload of one file uses SINGLE_FILE. */
  build: (db: PipelineDb, ctx: QueryContext) => Promise<Record<string, unknown>>
}

export const PUBLISH_LOCK = { key: 'publish:lock', ttlSeconds: 600 } as const

/**
 * An R2 put takes about 400 ms from production, so 64 shards in turn took 26 s (2027-01-02).
 * Workers opens six connections at once and queues the rest.
 */
const PUTS_AT_ONCE = 6

export interface PublishDeps {
  db: PipelineDb
  bucket: PublishBucket
  lock: LockStore
  epoch: string
  sourcesYaml: string
  payloads: readonly Publishable[]
  now: () => Date
}

export interface PayloadRun {
  name: string
  ms: number
  files: number
  /** Files whose content was not stored before. */
  stored: number
  bytes: number
  error?: string
}

export type PublishOutcome =
  | { status: 'held' }
  | { status: 'current' }
  /** Another run replaced the manifest first. */
  | { status: 'superseded'; runs: PayloadRun[] }
  | { status: 'published'; runs: PayloadRun[]; ms: number }

/** Publishes what has moved since the epoch's manifest. Throws when a first manifest would be incomplete. */
export async function publish(deps: PublishDeps): Promise<PublishOutcome> {
  const outcome = await withLock(deps.lock, PUBLISH_LOCK, 'publish', () => publishOnce(deps))
  return outcome.skipped ? { status: 'held' } : outcome.result
}

async function publishOnce(deps: PublishDeps): Promise<PublishOutcome> {
  const { db, bucket, epoch, payloads } = deps
  const started = Date.now()
  const before = await readManifest(bucket, epoch)
  // Before any build, so a write during the run leaves a payload newer than its stamp and the
  // next run rebuilds it, never the other way round.
  const terminal = await terminalStamps(db)
  const wanted: { payload: Publishable; stamp: string }[] = []
  for (const payload of payloads) {
    const own = payload.stamp ? await payload.stamp(db) : ''
    const stamp = payload.ownStampOnly ? own : `${terminal.key ?? ''}|${own}`
    const last = before?.manifest.payloads[payload.name]
    if (last?.stamp !== stamp || last.failed !== undefined) wanted.push({ payload, stamp })
  }
  if (before && wanted.length === 0) return { status: 'current' }

  const published: Manifest['payloads'] = {}
  const unmoved = { as_of: terminal.poll, computed_at: deps.now().toISOString() }
  const moved = new Set(wanted.map((w) => w.payload.name))
  for (const { name } of payloads) {
    const last = before?.manifest.payloads[name]
    // One whose own stamp did not move is what this poll would have built.
    if (last) published[name] = moved.has(name) ? last : { ...last, ...unmoved }
  }
  const known = new Set(
    Object.values((before?.manifest ?? (await newestOther(bucket)))?.payloads ?? {}).flatMap((p) =>
      Object.values(p.files),
    ),
  )
  const context = { ...queryContext(deps.sourcesYaml, terminal.poll), sourceLookups: lookups }
  const failing = await failingSources(db, terminal.poll, retiredSourceIds(context.registry))
  const runs: PayloadRun[] = []
  for (const { payload, stamp } of wanted) {
    const from = Date.now()
    const at = deps.now()
    const stamps = { as_of: terminal.poll, computed_at: at.toISOString() }
    const run: PayloadRun = { name: payload.name, ms: 0, files: 0, stored: 0, bytes: 0 }
    runs.push(run)
    try {
      const built = await payload.build(db, { ...context, now: () => at })
      const files: Record<string, string> = {}
      const unstored = new Map<string, string>()
      for (const [key, value] of Object.entries(built)) {
        const text = detachStamps(markFailing(value, failing), stamps)
        const hash = contentHashOfText(text)
        files[key] = hash
        run.files++
        run.bytes += text.length
        if (!known.has(hash)) unstored.set(hash, text)
      }
      const puts = [...unstored]
      for (let i = 0; i < puts.length; i += PUTS_AT_ONCE) {
        await Promise.all(
          puts.slice(i, i + PUTS_AT_ONCE).map(([hash, text]) =>
            withR2Retry(() =>
              bucket.put(fileKey(hash), text, {
                httpMetadata: { contentType: 'application/json' },
              }),
            ),
          ),
        )
      }
      for (const hash of unstored.keys()) known.add(hash)
      run.stored = unstored.size
      published[payload.name] = { stamp, ...stamps, files }
    } catch (error) {
      run.error = errorDetail(error)
      const last = published[payload.name]
      if (!last) throw new Error(`publish: ${payload.name} has never built`, { cause: error })
      published[payload.name] = { ...last, failed: at.toISOString() }
    }
    run.ms = Date.now() - from
  }

  const manifest: Manifest = {
    v: 1,
    published_at: deps.now().toISOString(),
    payloads: published,
  }
  const swapped = await withR2Retry(() =>
    bucket.put(manifestKey(epoch), JSON.stringify(manifest), {
      onlyIf: before ? { etagMatches: before.etag } : { etagDoesNotMatch: '*' },
      httpMetadata: { contentType: 'application/json' },
    }),
  )
  // R2 answers null when the condition fails.
  if (swapped === null) return { status: 'superseded', runs }
  return { status: 'published', runs, ms: Date.now() - started }
}

/** The per-source lookups the SKU histories share, one copy per isolate (source-lookups.ts). */
const lookups = keptSourceLookups()

/**
 * The manifest another build published last. A new epoch's first run finds most of its files
 * already stored under it, and a deploy waits for that run.
 */
async function newestOther(bucket: PublishBucket): Promise<Manifest | null> {
  const { objects } = await withR2Retry(() =>
    bucket.list({ prefix: `${PUBLISHED_PREFIX}/manifests/` }),
  )
  const newest = objects.sort((a, b) => b.uploaded.getTime() - a.uploaded.getTime())[0]
  const stored = newest && (await withR2Retry(() => bucket.get(newest.key)))
  return stored ? ManifestSchema.parse(JSON.parse(await stored.text())) : null
}
