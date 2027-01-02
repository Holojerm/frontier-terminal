// Published payloads: everything a public reader is served, built ahead of them into R2.
//
// A poll, the judge or an ingest writes D1; the publisher (publisher.ts) then rebuilds the
// payloads that write can have moved, stores each under the hash of its content, and last
// replaces one manifest. Readers take the manifest and the files it names, so they move from
// one set to the next in a single step and never ask D1 for anything.
//
// The manifest is kept per payload epoch (nuxt.config.ts › payloadEpoch): a build whose code
// can return a different shape reads and writes its own, and never another build's.
//
// `as_of` and `computed_at` move with every poll while the data under them rarely does, so a
// file carries a placeholder for each and the manifest carries the values. A poll that changed
// nothing stores no file.

import { z } from 'zod'

export const PUBLISHED_PREFIX = 'published'

/** `name` for a payload with one file, and any string for one of a family (an alert, a SKU). */
export const SINGLE_FILE = ''

const PublishedPayloadSchema = z.object({
  /** What the payload was built from: the terminal stamp and its own (Publishable.stamp). */
  stamp: z.string(),
  as_of: z.string().nullable(),
  computed_at: z.string(),
  /** File key to content hash. */
  files: z.record(z.string(), z.string()),
  /** Set while the newest build of this payload fails; `files` are then the last good ones. */
  failed: z.string().optional(),
})
export type PublishedPayload = z.infer<typeof PublishedPayloadSchema>

export const ManifestSchema = z.object({
  v: z.literal(1),
  published_at: z.string(),
  payloads: z.record(z.string(), PublishedPayloadSchema),
})
export type Manifest = z.infer<typeof ManifestSchema>

/** The R2 binding, as much of it as publishing uses. */
export interface PublishBucket {
  get(key: string): Promise<{ etag: string; text(): Promise<string> } | null>
  put(
    key: string,
    value: string,
    options?: {
      onlyIf?: { etagMatches?: string; etagDoesNotMatch?: string }
      httpMetadata?: { contentType: string }
    },
  ): Promise<unknown>
}

export const manifestKey = (epoch: string): string => `${PUBLISHED_PREFIX}/manifests/${epoch}.json`
export const fileKey = (hash: string): string => `${PUBLISHED_PREFIX}/files/${hash}.json`

/** The Worker's BLOB binding, or null where there is none (`nuxt dev`). */
export function publishBucket(): PublishBucket | null {
  const env = (globalThis as { __env__?: Record<string, unknown> }).__env__
  const bucket = env?.BLOB as PublishBucket | undefined
  return typeof bucket?.put === 'function' ? bucket : null
}

/** This build's epoch: a deploy that changed no file a query can read shares the last one's. */
export function publishEpoch(): string {
  const config = useRuntimeConfig()
  return config.payloadEpoch || config.public.buildSha || 'dev'
}

export interface StoredManifest {
  manifest: Manifest
  etag: string
}

export async function readManifest(
  bucket: PublishBucket,
  epoch: string,
): Promise<StoredManifest | null> {
  const object = await withR2Retry(() => bucket.get(manifestKey(epoch)))
  if (!object) return null
  return { manifest: ManifestSchema.parse(JSON.parse(await object.text())), etag: object.etag }
}

const AS_OF_SLOT = '$published:as_of'
const COMPUTED_AT_SLOT = '$published:computed_at'

interface Stamps {
  as_of: string | null
  computed_at: string
}

/** The file's text: `value` with this build's own stamps, at any depth, left as placeholders. */
export function detachStamps(value: unknown, { as_of, computed_at }: Stamps): string {
  return JSON.stringify(value, (key, field: unknown) => {
    if (key === 'as_of' && field === as_of && as_of !== null) return AS_OF_SLOT
    if (key === 'computed_at' && field === computed_at) return COMPUTED_AT_SLOT
    return field
  })
}

export function attachStamps(text: string, { as_of, computed_at }: Stamps): string {
  return text
    .replaceAll(`"${AS_OF_SLOT}"`, JSON.stringify(as_of))
    .replaceAll(`"${COMPUTED_AT_SLOT}"`, JSON.stringify(computed_at))
}

/**
 * Which file of a family holds `key`. A family is stored in shards: one file per alert would
 * put 2,000 hashes in the manifest every reader loads, and one file for all of them would be
 * megabytes for a reader who wants one.
 */
export function shardOf(key: string, shards: number): string {
  // FNV-1a: stable across builds, and a SKU key has no uniform part to slice.
  let hash = 0x811c9dc5
  for (let i = 0; i < key.length; i++) {
    hash = Math.imul(hash ^ key.charCodeAt(i), 0x01000193) >>> 0
  }
  return String(hash % shards)
}

/** A family's members in their shards, each shard a file. Every shard exists, so a reader can tell "no such key" from "not published". */
export function sharded<T>(
  members: Iterable<readonly [string, T]>,
  shards: number,
): Record<string, Record<string, T>> {
  const files: Record<string, Record<string, T>> = Object.fromEntries(
    Array.from({ length: shards }, (_, i) => [String(i), {}]),
  )
  for (const [key, value] of members) files[shardOf(key, shards)]![key] = value
  return files
}

/** One published file of `payload`, parsed afresh so a caller may change it. */
export async function readPublishedFile<T>(
  bucket: PublishBucket,
  payload: PublishedPayload,
  key: string = SINGLE_FILE,
): Promise<T | null> {
  const hash = payload.files[key]
  if (hash === undefined) return null
  const object = await withR2Retry(() => bucket.get(fileKey(hash)))
  // The publisher stores a file before the manifest that names it, and the sweep keeps what
  // any manifest names.
  if (!object) throw new Error(`published file ${hash} is missing`)
  return JSON.parse(attachStamps(await object.text(), payload)) as T
}
