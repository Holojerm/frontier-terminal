// Deletes published files no manifest names. A poll stores the files it changed and leaves the
// ones they replaced, and a deploy with a new payload epoch leaves a whole set behind.

const SWEEP_KEY = 'publish:swept'
const SWEEP_EVERY_SECONDS = 23 * 60 * 60

/**
 * An unnamed file stays this long after it was stored. An isolate may still be answering from
 * the manifest before last, and a run stores its files before the manifest that names them.
 */
const FILE_GRACE_MS = 24 * 60 * 60_000
/** Another epoch's manifest stays this long after its last publish, so a rollback finds its files. */
const MANIFEST_GRACE_MS = 14 * 24 * 60 * 60_000
/** R2 deletes at most this many keys a call. */
const DELETE_AT_ONCE = 1000

/**
 * Once a day; 0 on the other runs. Returns how many objects went. It holds the publish lease: a
 * run can store content an old unnamed file already has, and would lose it to a sweep that had
 * listed the old one.
 */
export async function sweepDaily(
  bucket: PublishBucket,
  store: LockStore,
  epoch: string,
  now: Date,
): Promise<number> {
  if ((await store.get(SWEEP_KEY)) !== null) return 0
  const outcome = await withLock(store, PUBLISH_LOCK, 'sweep', () =>
    sweepPublished(bucket, epoch, now),
  )
  if (outcome.skipped) return 0
  await store.put(SWEEP_KEY, now.toISOString(), SWEEP_EVERY_SECONDS)
  return outcome.result
}

export async function sweepPublished(
  bucket: PublishBucket,
  epoch: string,
  now: Date,
): Promise<number> {
  const age = (o: { uploaded: Date }) => now.getTime() - o.uploaded.getTime()
  // The files first: one stored after this listing is not in it, whatever names it.
  const files = await listAll(bucket, `${PUBLISHED_PREFIX}/files/`)
  const manifests = await listAll(bucket, `${PUBLISHED_PREFIX}/manifests/`)
  const gone: string[] = []
  const named = new Set<string>()
  for (const object of manifests) {
    if (object.key !== manifestKey(epoch) && age(object) > MANIFEST_GRACE_MS) {
      gone.push(object.key)
      continue
    }
    const stored = await withR2Retry(() => bucket.get(object.key))
    // Unread is not unnamed: without every manifest, nothing is known to be unused.
    if (!stored) throw new Error(`sweep: ${object.key} is listed and unreadable`)
    const manifest = ManifestSchema.parse(JSON.parse(await stored.text()))
    for (const payload of Object.values(manifest.payloads)) {
      for (const hash of Object.values(payload.files)) named.add(fileKey(hash))
    }
  }
  for (const object of files) {
    if (!named.has(object.key) && age(object) > FILE_GRACE_MS) gone.push(object.key)
  }
  for (let i = 0; i < gone.length; i += DELETE_AT_ONCE) {
    await withR2Retry(() => bucket.delete(gone.slice(i, i + DELETE_AT_ONCE)))
  }
  return gone.length
}

async function listAll(bucket: PublishBucket, prefix: string) {
  const objects: { key: string; uploaded: Date }[] = []
  let cursor: string | undefined
  do {
    const page = await withR2Retry(() => bucket.list({ prefix, cursor }))
    objects.push(...page.objects)
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  return objects
}
