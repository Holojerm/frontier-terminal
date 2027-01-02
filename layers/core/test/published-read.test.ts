// What a reader gets from the published set while R2 is slow, out, or has nothing for this build.

import { env } from 'cloudflare:test'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const real = env.BLOB as unknown as PublishBucket
let gets: string[] = []
let fault: Error | null = null
let held: Promise<void> | null = null
const bucket: PublishBucket = {
  put: (...args) => real.put(...args),
  list: (options) => real.list(options),
  delete: (keys) => real.delete(keys),
  get: async (key) => {
    gets.push(key)
    await held
    if (fault) throw fault
    return real.get(key)
  },
}

/** Where the Worker's bindings are (published.ts › publishBucket). */
const bindings = globalThis as { __env__?: unknown }
const before = bindings.__env__

const store = async (rows: number, at: string) => {
  const text = JSON.stringify({ rows })
  const hash = contentHashOfText(text)
  await real.put(fileKey(hash), text)
  const stamps = { as_of: at, computed_at: at }
  const manifest: Manifest = {
    v: 1,
    published_at: at,
    payloads: { pay: { stamp: at, ...stamps, files: { [SINGLE_FILE]: hash } } },
  }
  await real.put(manifestKey('read-test'), JSON.stringify(manifest))
}
const rows = async () => (await (await publishedSet()).payload('pay')) as unknown
const manifestReads = () => gets.filter((k) => k === manifestKey('read-test')).length

beforeEach(async () => {
  bindings.__env__ = { BLOB: bucket }
  vi.stubGlobal('useRuntimeConfig', () => ({ payloadEpoch: 'read-test', public: {} }))
  gets = []
  fault = null
  held = null
  forgetPublished()
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-20T12:00:00Z') })
  await store(1, '2026-12-20T12:00:00.000Z')
})
afterAll(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  bindings.__env__ = before
})

const later = (ms: number) => vi.setSystemTime(Date.now() + ms)

describe('the published set', () => {
  it('asks R2 for the manifest once in MANIFEST_KEEP_MS, then sees the next publish', async () => {
    expect(await rows()).toMatchObject({ rows: 1 })
    await store(2, '2026-12-20T12:00:01.000Z')
    expect(await rows()).toMatchObject({ rows: 1 })
    expect(manifestReads()).toBe(1)
    later(MANIFEST_KEEP_MS)
    expect(await rows()).toMatchObject({ rows: 2 })
  })

  it('answers the others from the kept manifest while one request reads the next', async () => {
    await rows()
    later(MANIFEST_KEEP_MS)
    let release = () => {}
    held = new Promise((resolve) => (release = resolve))
    const slow = publishedSet()
    expect((await publishedSet()).stamp).toBe('2026-12-20T12:00:00.000Z')
    expect(manifestReads()).toBe(2)
    release()
    await slow
  })

  it('keeps answering from the last manifest while R2 is out', async () => {
    await rows()
    later(MANIFEST_KEEP_MS)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    fault = new Error('R2 is out')
    expect(await rows()).toMatchObject({ rows: 1 })
  })

  it('answers 503, never an empty payload, when nothing is published', async () => {
    await real.delete([manifestKey('read-test')])
    await expect(publishedSet()).rejects.toMatchObject({ statusCode: 503 })
    bindings.__env__ = {}
    await expect(publishedSet()).rejects.toMatchObject({ statusCode: 503 })
  })
})
