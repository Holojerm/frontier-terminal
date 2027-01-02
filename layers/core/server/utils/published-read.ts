// The read side of published.ts: what every page, API route, feed and MCP tool answers from.
// Nothing here can reach D1, and `bun run load:check` fails the build on a public read that does.

import type { PayloadFamilies, PayloadTypes } from '#server/registries/payloads'

/** Everything published at one moment. Every read of one answer goes through one set, so its files agree. */
export interface PublishedSet {
  /** Moves with every publish: what the HTML cache is keyed on. */
  stamp: string
  /** A whole payload as it is served, with its license and schema version. */
  payload<K extends keyof PayloadTypes>(name: K, file?: string): Promise<PayloadTypes[K]>
  /** One of a family as it is served, or null when there is no such member. */
  member<K extends keyof PayloadFamilies>(name: K, key: string): Promise<PayloadFamilies[K] | null>
  /** A file as it is stored, or null when the payload has none by that key. */
  file<T>(name: string, key: string): Promise<T | null>
}

/** How long an isolate answers from a manifest before it asks R2 for the newest. */
export const MANIFEST_KEEP_MS = 5_000

interface Kept {
  epoch: string
  manifest: Manifest
  readAt: number
}
let kept: Kept | undefined

/** Makes the next read ask R2, for a caller in the isolate that just published. */
export function forgetPublished(): void {
  kept = undefined
}

/**
 * One request reads R2 when the kept manifest is due, and the rest answer from the kept one
 * meanwhile. They never wait on its read: a Worker drops a promise whose request has ended, and
 * everyone waiting on it would hang.
 */
async function newestManifest(bucket: PublishBucket): Promise<Manifest> {
  const epoch = publishEpoch()
  const held = kept?.epoch === epoch ? kept : undefined
  if (held && Date.now() - held.readAt < MANIFEST_KEEP_MS) return held.manifest
  if (held) held.readAt = Date.now()
  try {
    const stored = await readManifest(bucket, epoch)
    if (!stored) throw notPublished(`no manifest for epoch ${epoch}`)
    // Two cold reads can finish in either order.
    const newer = kept?.epoch === epoch && kept.manifest.published_at > stored.manifest.published_at
    if (!newer) kept = { epoch, manifest: stored.manifest, readAt: Date.now() }
    return newer && kept ? kept.manifest : stored.manifest
  } catch (error) {
    // R2 is out for a moment: the last manifest still names whole files.
    if (!held) throw error
    logEvent('warn', 'manifest_unread', { error: errorDetail(error) })
    return held.manifest
  }
}

export const notPublished = (what: string) =>
  createError({ statusCode: 503, message: 'The data is not available right now', data: { what } })

/** The newest set. In `nuxt dev`, which has no R2, payloads are built from the local database as they are asked for. */
export async function publishedSet(): Promise<PublishedSet> {
  const bucket = publishBucket()
  if (bucket)
    return setOf(await newestManifest(bucket), (hash) => objectText(bucket, fileKey(hash)))
  if (import.meta.dev) return (await import('./published-dev')).builtSet()
  throw notPublished('no BLOB binding')
}

/** One payload of the newest set, as it is served. */
export const publishedPayload = async <K extends keyof PayloadTypes>(
  name: K,
): Promise<PayloadTypes[K]> => (await publishedSet()).payload(name)

/** The set `manifest` names, its files read with `text`. */
export function setOf(manifest: Manifest, text: (hash: string) => Promise<string>): PublishedSet {
  return setFrom(manifest.published_at, async (name) => {
    const payload = manifest.payloads[name]
    return payload ? storedFiles(payload, text) : null
  })
}

/** The files `payload` names, each with its stamps filled in. */
export const storedFiles = (
  payload: Pick<PublishedPayload, 'files' | 'as_of' | 'computed_at'>,
  text: (hash: string) => Promise<string>,
): PayloadFiles => ({
  keys: Object.keys(payload.files),
  read: async (key) => {
    const hash = payload.files[key]
    // Parsed for each caller, which may change what it gets.
    return hash === undefined
      ? null
      : (JSON.parse(attachStamps(await text(hash), payload)) as unknown)
  },
})

interface PayloadFiles {
  keys: string[]
  read: (key: string) => Promise<unknown>
}

export function setFrom(
  stamp: string,
  files: (name: string) => Promise<PayloadFiles | null>,
): PublishedSet {
  const open = async (name: string) => {
    const found = await files(name)
    if (!found) throw notPublished(name)
    return found
  }
  return {
    stamp,
    async payload<K extends keyof PayloadTypes>(name: K, file: string = SINGLE_FILE) {
      const value = await (await open(name)).read(file)
      if (value === null) throw notPublished(`${name}/${file}`)
      return served(value as PayloadTypes[K])
    },
    async member<K extends keyof PayloadFamilies>(name: K, key: string) {
      const payload = await open(name)
      const shard = await payload.read(shardOf(key, payload.keys.length))
      if (shard === null) throw notPublished(`${name}/${key}`)
      const members = shard as Record<string, PayloadFamilies[K]>
      return Object.hasOwn(members, key) ? served(members[key]!) : null
    },
    file: async <T>(name: string, key: string) => (await (await open(name)).read(key)) as T | null,
  }
}

// ---- object text ----------------------------------------------------------------

/** Text an isolate keeps, in characters. A lab page reads about 1M of them. */
const KEEP_CHARS = 8_000_000
const texts = new Map<string, string>()
let textChars = 0

function keepText(r2Key: string, text: string): void {
  if (text.length > KEEP_CHARS / 2 || texts.has(r2Key)) return
  texts.set(r2Key, text)
  textChars += text.length
  for (const [oldest, old] of texts) {
    if (textChars <= KEEP_CHARS) break
    texts.delete(oldest)
    textChars -= old.length
  }
}

/** The text of an object that never changes under its name, so the isolate and then the colo keep it. */
export async function objectText(bucket: PublishBucket, r2Key: string): Promise<string> {
  const held = texts.get(r2Key)
  if (held !== undefined) {
    // Last used, last out.
    texts.delete(r2Key)
    texts.set(r2Key, held)
    return held
  }
  const colo = (globalThis as { caches?: { default?: Cache } }).caches?.default
  const key = `https://published.invalid/${r2Key}`
  const near = await colo?.match(key).catch(() => undefined)
  if (near) {
    const text = await near.text()
    keepText(r2Key, text)
    return text
  }
  const object = await withR2Retry(() => bucket.get(r2Key))
  // The publisher stores a file before the manifest that names it, and the sweep keeps what
  // any manifest names.
  if (!object) throw notPublished(r2Key)
  const text = await object.text()
  keepText(r2Key, text)
  await colo
    ?.put(key, new Response(text, { headers: { 'cache-control': 'public, max-age=86400' } }))
    .catch(() => undefined)
  return text
}
