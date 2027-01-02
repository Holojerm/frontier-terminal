// What the terminal knew at the end of each past UTC day, kept as files in R2, so an `as_of`
// request is answered like any other: from published files, never from D1.
//
// A payload that answers `as_of` (Publishable.asOf) has a version at each midnight. Each new day
// keeps a copy of what was live at midnight. A day with no copy is built by the payload's own
// query with `ctx.at` set to that midnight: the days before versions were kept, one where the
// Worker was down, or one a deploy published over. An instant T is answered by the newest version
// at or before T, which the answer names, so it never holds anything learned after T.
//
// Before the store's first fetch, an answer only moves when the Internet Archive took a capture
// or a company filed, so only those days have versions (AsOfVersions.earlier).
//
// Versions outlive the build that made them: a deploy neither rebuilds nor deletes them, and each
// says which schema it was built under. To rebuild a payload's whole past (its query was wrong, or
// older rows were added), raise its `rev`. The old versions answer until the new ones are all there.

import { z } from 'zod'

import type { PipelineDb } from './pipeline-store'

export const VERSIONS_PREFIX = `${PUBLISHED_PREFIX}/asof`

const DAY_MS = 86_400_000

export interface AsOfVersions {
  /** Raise it to build every version of this payload again. */
  rev: number
  /** Days before the store's first fetch on which the answer moved, as YYYY-MM-DD. */
  earlier?: (db: PipelineDb) => Promise<string[]>
}

const VersionSchema = z.object({
  v: z.literal(1),
  /** The midnight it answers for. */
  at: z.string(),
  as_of: z.string().nullable(),
  computed_at: z.string(),
  schema_version: z.string(),
  /** How it was made, and the keys the change log cannot confirm (PointInTimeMeta). */
  method: z.array(z.string()),
  unverified: z.array(z.string()),
  event_time: z.boolean(),
  files: z.record(z.string(), z.string()),
})
export type PayloadVersion = z.infer<typeof VersionSchema>

export const parseVersion = (text: string): PayloadVersion => VersionSchema.parse(JSON.parse(text))

const KeptSchema = z.object({
  rev: z.number(),
  /** Every version's midnight, oldest first. */
  at: z.array(z.string()),
})
type Kept = z.infer<typeof KeptSchema>

export const VersionIndexSchema = z.object({
  v: z.literal(1),
  payloads: z.record(
    z.string(),
    z.object({
      /** What readers are answered from; none until a first set is complete. */
      kept: KeptSchema.optional(),
      /** A set still being built, for a new payload or a raised `rev`. */
      building: KeptSchema.optional(),
    }),
  ),
})
export type VersionIndex = z.infer<typeof VersionIndexSchema>

export const VERSION_INDEX_KEY = `${VERSIONS_PREFIX}/index.json`
export const versionFileKey = (hash: string) => `${VERSIONS_PREFIX}/files/${hash}.json`
export const versionKey = (name: string, rev: number, at: string) =>
  `${VERSIONS_PREFIX}/${name}/${rev}/${at}.json`

const JSON_TYPE = { httpMetadata: { contentType: 'application/json' } }

export async function readVersionIndex(bucket: PublishBucket): Promise<VersionIndex> {
  const object = await withR2Retry(() => bucket.get(VERSION_INDEX_KEY))
  if (!object) return { v: 1, payloads: {} }
  return VersionIndexSchema.parse(JSON.parse(await object.text()))
}

export const midnight = (day: string) => `${day}T00:00:00.000Z`
/** The midnight that ends `day`. */
const endOf = (day: string) => midnight(utcDay(new Date(Date.parse(midnight(day)) + DAY_MS)))

/** Every midnight a payload should have a version at, oldest first. */
export async function wantedVersions(
  db: PipelineDb,
  asOf: AsOfVersions,
  now: Date,
): Promise<string[]> {
  const first = await firstSnapshotAt(db)
  if (first === null) return []
  const today = midnight(utcDay(now))
  const daily: string[] = []
  for (let at = endOf(first.slice(0, 10)); at <= today; at = endOf(at.slice(0, 10))) daily.push(at)
  const start = endOf(first.slice(0, 10))
  const earlier = asOf.earlier ? (await asOf.earlier(db)).map(endOf).filter((at) => at < start) : []
  return [...new Set(earlier)].sort().concat(daily)
}

export interface VersionDeps {
  db: PipelineDb
  bucket: PublishBucket
  lock: LockStore
  /** The live set's epoch: what today's version is a copy of. */
  epoch: string
  sourcesYaml: string
  payloads: readonly Publishable[]
  now: () => Date
  /**
   * 'today' copies the live set as it stood at midnight, and has to run before the day's first
   * publish replaces it. 'missing' builds what has no version, oldest first, and starts none
   * after `budgetMs`.
   */
  keep: 'today' | 'missing'
  budgetMs: number
}

export const VERSIONS_LOCK = { key: 'publish:versions-lock', ttlSeconds: 600 } as const

export type VersionsOutcome =
  | { status: 'held' }
  | { status: 'done' | 'more'; copied: number; built: number; left: number; failed: string[] }

/** The index is rewritten this often in a run, so one that is cut off repeats little. */
const INDEX_EVERY = 25

export async function keepVersions(deps: VersionDeps): Promise<VersionsOutcome> {
  const outcome = await withLock(deps.lock, VERSIONS_LOCK, 'versions', () => keepOnce(deps))
  return outcome.skipped ? { status: 'held' } : outcome.result
}

async function keepOnce(deps: VersionDeps): Promise<VersionsOutcome> {
  const { db, bucket } = deps
  const until = Date.now() + deps.budgetMs
  const index = await readVersionIndex(bucket)
  const live = (await readManifest(bucket, deps.epoch))?.manifest
  const today = midnight(utcDay(deps.now()))
  // The live set as it stood at midnight is exactly what was known then.
  const copyable = live !== undefined && live.published_at < today
  const out = { copied: 0, built: 0, left: 0, failed: [] as string[] }
  let unsaved = 0
  const save = async () => {
    if (unsaved === 0) return
    await withR2Retry(() => bucket.put(VERSION_INDEX_KEY, JSON.stringify(index), JSON_TYPE))
    unsaved = 0
  }

  for (const payload of deps.payloads) {
    if (!payload.asOf) continue
    const { name, asOf } = payload
    const entry = (index.payloads[name] ??= {})
    const current = entry.kept?.rev === asOf.rev
    const set: Kept = current
      ? entry.kept!
      : entry.building?.rev === asOf.rev
        ? entry.building
        : (entry.building = { rev: asOf.rev, at: [] })
    const wanted = await wantedVersions(db, asOf, deps.now())
    const have = new Set(set.at)
    const missing = wanted.filter(
      (at) => !have.has(at) && (deps.keep === 'missing' || (at === today && copyable)),
    )
    // Consecutive versions share most files, so the last one's are not stored again.
    let stored = new Set<string>()
    for (const [i, at] of missing.entries()) {
      if (Date.now() >= until) {
        out.left += missing.length - i
        break
      }
      try {
        const source = live?.payloads[name]
        const copy = at === today && copyable && source
        const version = copy
          ? await copyLive(bucket, source, live.published_at, at)
          : await buildAt(deps, payload, at, stored)
        await withR2Retry(() =>
          bucket.put(versionKey(name, asOf.rev, at), JSON.stringify(version), JSON_TYPE),
        )
        stored = new Set(Object.values(version.files))
        set.at = [...set.at, at].sort()
        out[copy ? 'copied' : 'built']++
        if (++unsaved >= INDEX_EVERY) await save()
      } catch (error) {
        // One bad day must not hold up every later one of another payload.
        out.failed.push(`${name} at ${at}: ${errorDetail(error)}`)
        out.left += missing.length - i
        break
      }
    }
    if (!current && wanted.length > 0 && wanted.every((at) => set.at.includes(at))) {
      entry.kept = set
      delete entry.building
      unsaved++
    }
  }
  await save()
  return { status: out.left > 0 ? 'more' : 'done', ...out }
}

async function putFiles(
  bucket: PublishBucket,
  texts: Record<string, string>,
  stored: ReadonlySet<string>,
): Promise<Record<string, string>> {
  const files: Record<string, string> = {}
  const unstored = new Map<string, string>()
  for (const [key, text] of Object.entries(texts)) {
    const hash = contentHashOfText(text)
    files[key] = hash
    if (!stored.has(hash)) unstored.set(hash, text)
  }
  await eachOf([...unstored], ([hash, text]) =>
    withR2Retry(() => bucket.put(versionFileKey(hash), text, JSON_TYPE)),
  )
  return files
}

async function copyLive(
  bucket: PublishBucket,
  live: PublishedPayload,
  publishedAt: string,
  at: string,
): Promise<PayloadVersion> {
  const texts: Record<string, string> = {}
  await eachOf(Object.entries(live.files), async ([key, hash]) => {
    const object = await withR2Retry(() => bucket.get(fileKey(hash)))
    if (!object) throw new Error(`live file ${hash} is missing`)
    texts[key] = await object.text()
  })
  return {
    v: 1,
    at,
    as_of: live.as_of,
    computed_at: live.computed_at,
    schema_version: SCHEMA_VERSION,
    method: [`The payload as it stood on the site at ${at}, last published ${publishedAt}.`],
    unverified: [],
    event_time: false,
    files: await putFiles(bucket, texts, new Set()),
  }
}

async function buildAt(
  { db, bucket, sourcesYaml, now }: VersionDeps,
  payload: Publishable,
  at: string,
  stored: ReadonlySet<string>,
): Promise<PayloadVersion> {
  const built = now()
  const context = queryContext(sourcesYaml, await pollStampAt(db, at), () => built, at)
  const files = await payload.build(db, context)
  const stamps = { as_of: context.as_of, computed_at: built.toISOString() }
  const { method, unverified } = pointInTimeMeta(context.notes)
  const texts = Object.fromEntries(
    Object.entries(files).map(([key, value]) => [key, detachStamps(value, stamps)]),
  )
  return {
    v: 1,
    at,
    ...stamps,
    schema_version: SCHEMA_VERSION,
    method,
    unverified,
    event_time: context.notes.eventTime,
    files: await putFiles(bucket, texts, stored),
  }
}
