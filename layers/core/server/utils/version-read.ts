// The read side of payload-versions.ts: what a request with `as_of` is answered from. Like
// published-read.ts, nothing here can reach D1.

/** The version that answers, and what it says about itself. */
export interface VersionAnswer {
  version: Pick<PayloadVersion, 'at' | 'schema_version' | 'method' | 'unverified' | 'event_time'>
  set: PublishedSet
}

/** A day's version is added once, so an isolate can answer from an old index for this long. */
const INDEX_KEEP_MS = 60_000

let kept: { index: VersionIndex; readAt: number } | undefined

/** Makes the next read ask R2, for a test that has just kept versions. */
export function forgetVersions(): void {
  kept = undefined
}

/** One request renews a due index and the rest use the kept one (published-read.ts › newestManifest). */
async function newestIndex(bucket: PublishBucket): Promise<VersionIndex> {
  const held = kept
  if (held && Date.now() - held.readAt < INDEX_KEEP_MS) return held.index
  if (held) held.readAt = Date.now()
  try {
    const index = await readVersionIndex(bucket)
    kept = { index, readAt: Date.now() }
    return index
  } catch (error) {
    if (!held) throw error
    logEvent('warn', 'version_index_unread', { error: errorDetail(error) })
    return held.index
  }
}

/** The newest version of `name` at or before `at`, or a 400 that names the first one. */
async function versionAt(bucket: PublishBucket, name: string, at: string): Promise<VersionAnswer> {
  const versions = (await newestIndex(bucket)).payloads[name]?.kept
  if (!versions) throw notPublished(`no versions of ${name}`)
  const newest = versions.at.findLast((v) => v <= at)
  if (!newest) {
    throw createError({
      statusCode: 400,
      message: `as_of ${at} is before the first day we can answer for (${versions.at[0]}), so we have no data for then`,
    })
  }
  const version = parseVersion(await objectText(bucket, versionKey(name, versions.rev, newest)))
  const set = setFrom(newest, async (asked) =>
    asked === name
      ? storedFiles(version, (hash) => objectText(bucket, versionFileKey(hash)))
      : null,
  )
  return { version, set }
}

/**
 * What `read` takes from `name` as it stood at `at` (a validated `as_of`), with `point_in_time`.
 * `read` is the one the live answer uses, so the two cannot differ in shape. `key` is the one
 * entity the answer is about, when it is about one. Null stays null: not known then.
 */
export async function answerAt<T extends object | null>(
  name: string,
  at: string,
  read: (set: PublishedSet) => Promise<T>,
  key?: string,
  bucket: PublishBucket | null = publishBucket(),
): Promise<AsOfPayload<T>> {
  const { version, set } = bucket
    ? await versionAt(bucket, name, at)
    : import.meta.dev
      ? await (await import('./published-dev')).builtVersion(name, at)
      : await Promise.reject(notPublished('no BLOB binding'))
  const data = await read(set)
  if (data === null) return null as AsOfPayload<T>
  return {
    ...data,
    // Its own: a version keeps the shape of the build that made it.
    schema_version: version.schema_version,
    point_in_time: {
      requested: at,
      version: version.at,
      method: version.method,
      unverified: key ? version.unverified.filter((k) => k === key) : version.unverified,
      license: asOfLicense(
        at,
        undefined,
        undefined,
        version.event_time ? EVENT_TIME_PUBLISHED : at,
      ),
    },
  } as unknown as AsOfPayload<T>
}

/**
 * The archive backfill and the filed facts both landed on the split day
 * (2026-11-04), so data an event-time answer reads was published here no
 * earlier than that, however old the instant it describes.
 */
const EVENT_TIME_PUBLISHED = LICENSE_SPLIT_EFFECTIVE
