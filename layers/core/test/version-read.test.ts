// What `as_of` is answered from: the newest version at or before the instant, in its own shape.

import { env } from 'cloudflare:test'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const bucket = env.BLOB as unknown as PublishBucket
const NAME = 'price-history'

const version = (at: string, files: Record<string, string>, over: Partial<PayloadVersion> = {}) =>
  ({
    v: 1,
    at,
    as_of: at,
    computed_at: at,
    schema_version: '1.50.0',
    method: ['m'],
    unverified: ['model:a', 'model:b'],
    event_time: false,
    files,
    ...over,
  }) satisfies PayloadVersion

const DAYS = ['2026-08-01T00:00:00.000Z', '2026-12-02T00:00:00.000Z', '2026-12-03T00:00:00.000Z']
const store = (r2Key: string, value: unknown) => bucket.put(r2Key, JSON.stringify(value))

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date('2026-12-20T12:00:00.000Z'), toFake: ['Date'] })
  vi.stubGlobal('useRuntimeConfig', () => ({ public: {} }))
  forgetVersions()
  for (const [i, at] of DAYS.entries()) {
    const shard = shardOf('model:a', 1)
    await store(versionFileKey(`h${i}`), { 'model:a': { day: i, license: 'x' } })
    await store(versionKey(NAME, 1, at), version(at, { [shard]: `h${i}` }, { event_time: i === 0 }))
  }
  await store(VERSION_INDEX_KEY, {
    v: 1,
    payloads: { [NAME]: { kept: { rev: 1, at: DAYS } }, prices: { building: { rev: 1, at: [] } } },
  })
})
afterAll(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const ask = (at: string, key = 'model:a') =>
  answerAt(NAME, at, (set) => set.member('price-history', key), key, bucket)

describe('an as_of answer', () => {
  it('is the newest version at or before the instant, and says which', async () => {
    expect(await ask('2026-12-02T23:59:59.999Z')).toMatchObject({
      day: 1,
      schema_version: '1.50.0',
      point_in_time: {
        requested: '2026-12-02T23:59:59.999Z',
        version: DAYS[1],
        method: ['m'],
        unverified: ['model:a'],
      },
    })
    expect(await ask(DAYS[2]!)).toMatchObject({ day: 2 })
    expect(await ask('2026-12-20T00:00:00.000Z')).toMatchObject({ day: 2 })
  })

  it('is licensed by the instant, or by our publishing it when it is in event time', async () => {
    const license = async (at: string) => (await ask(at))!.point_in_time.license
    expect(await license('2026-08-15T00:00:00.000Z')).toBe(
      asOfLicense('2026-08-15T00:00:00.000Z', undefined, undefined, LICENSE_SPLIT_EFFECTIVE),
    )
    expect(await license(DAYS[2]!)).toBe(asOfLicense(DAYS[2]!))
  })

  it('is null for what was not known, and a 400 before the first version', async () => {
    expect(await ask(DAYS[1]!, 'model:zz')).toBeNull()
    await expect(ask('2026-07-31T23:59:59.000Z')).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringContaining(DAYS[0]!),
    })
  })

  it('is a 503 until a payload’s first set of versions is whole', async () => {
    await expect(
      answerAt('prices', DAYS[1]!, (set) => set.payload('prices'), undefined, bucket),
    ).rejects.toMatchObject({ statusCode: 503 })
  })

  it('finds a new day’s version within a minute', async () => {
    await ask(DAYS[2]!)
    const at = '2026-12-04T00:00:00.000Z'
    await store(versionFileKey('h3'), { 'model:a': { day: 3 } })
    await store(versionKey(NAME, 1, at), version(at, { [shardOf('model:a', 1)]: 'h3' }))
    await store(VERSION_INDEX_KEY, {
      v: 1,
      payloads: { [NAME]: { kept: { rev: 1, at: [...DAYS, at] } } },
    })
    expect(await ask(at)).toMatchObject({ day: 2 })
    vi.setSystemTime(new Date('2026-12-20T12:01:00.000Z'))
    expect(await ask(at)).toMatchObject({ day: 3 })
  })
})
