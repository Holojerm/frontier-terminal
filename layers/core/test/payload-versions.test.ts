// The daily versions `as_of` is answered from: a copy of what was live at midnight, a build for a
// day with no copy, and a set that only answers once it is whole.

import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'

import { fixtureText } from '#layers/core/test/pipeline/fixtures'
import { memoryStore, wipeStore } from '#layers/core/test/pipeline/harness'

const bucket = env.BLOB as unknown as PublishBucket
const sourcesYaml = fixtureText('sources.yaml')
const EPOCH = 'versions-test'

let builds: string[] = []
const prices = (rev = 1, earlier?: AsOfVersions['earlier']): Publishable => ({
  name: 'prices',
  asOf: { rev, earlier },
  build: async (_db, ctx) => {
    if (ctx.at) {
      builds.push(ctx.at)
      ctx.notes.method.add('rebuilt')
      ctx.notes.unverified.add('model:x')
    }
    return {
      [SINGLE_FILE]: { as_of: ctx.as_of, computed_at: ctx.now().toISOString(), known: ctx.at },
    }
  },
})

const keep = (payload: Publishable, now: string, over: Partial<VersionDeps> = {}) =>
  keepVersions({
    db,
    bucket,
    lock: memoryStore(),
    epoch: EPOCH,
    sourcesYaml,
    payloads: [payload],
    now: () => new Date(now),
    keep: 'missing',
    budgetMs: 60_000,
    ...over,
  })
const publishAt = (payload: Publishable, now: string) =>
  publish({
    db,
    bucket,
    lock: memoryStore(),
    epoch: EPOCH,
    sourcesYaml,
    payloads: [payload],
    now: () => new Date(now),
  })
const index = async () => (await readVersionIndex(bucket)).payloads.prices!
const version = async (rev: number, at: string) =>
  JSON.parse(await (await bucket.get(versionKey('prices', rev, at)))!.text()) as PayloadVersion
const textOf = async (v: PayloadVersion) =>
  JSON.parse(await (await bucket.get(versionFileKey(v.files['']!)))!.text()) as { known: unknown }

const midnights = (...days: number[]) =>
  days.map((d) => `2026-12-${String(d).padStart(2, '0')}T00:00:00.000Z`)

beforeEach(async () => {
  await wipeStore()
  await bucket.delete([VERSION_INDEX_KEY, manifestKey(EPOCH)])
  builds = []
  await db.insert(schema.sourceStats).values({
    source_id: 'openai-pricing',
    snapshot_count: 1,
    first_fetched_at: '2026-12-01T09:00:00Z',
    last_fetched_at: '2026-12-01T09:00:00Z',
  } as typeof schema.sourceStats.$inferInsert)
})

describe('the versions of a payload', () => {
  it('are one a midnight since the first fetch, and one after each earlier day it moved', async () => {
    const payload = prices(1, async () => ['2023-03-07', '2023-03-07', '2026-12-01'])
    expect(await keep(payload, '2026-12-04T10:00:00Z')).toMatchObject({ status: 'done', built: 4 })
    expect((await index()).kept!.at).toEqual(['2023-03-08T00:00:00.000Z', ...midnights(2, 3, 4)])
    expect(builds).toEqual((await index()).kept!.at)
    expect(await version(1, midnights(3)[0]!)).toMatchObject({
      method: ['rebuilt'],
      unverified: ['model:x'],
      schema_version: SCHEMA_VERSION,
    })
  })

  it('are built once: the next run only adds the next day', async () => {
    await keep(prices(), '2026-12-04T10:00:00Z')
    builds = []
    expect(await keep(prices(), '2026-12-04T10:05:00Z')).toMatchObject({ status: 'done', built: 0 })
    await keep(prices(), '2026-12-05T00:05:00Z')
    expect(builds).toEqual(midnights(5))
  })

  it('copies what was live at midnight, before the day’s first publish', async () => {
    await publishAt(prices(), '2026-12-03T22:00:00Z')
    expect(await keep(prices(), '2026-12-04T00:05:00Z', { keep: 'today' })).toMatchObject({
      copied: 1,
      built: 0,
    })
    const copied = await version(1, midnights(4)[0]!)
    expect(copied.method[0]).toContain('last published 2026-12-03T22:00:00.000Z')
    expect(await textOf(copied)).toMatchObject({ known: null })
    // The days before it are still missing, so nothing is answered from this set yet.
    expect((await index()).kept).toBeUndefined()
    await keep(prices(), '2026-12-04T00:10:00Z')
    expect(builds).toEqual(midnights(2, 3))
    expect((await index()).kept!.at).toEqual(midnights(2, 3, 4))
  })

  it('never copies a set published after midnight', async () => {
    await publishAt(prices(), '2026-12-04T00:02:00Z')
    expect(await keep(prices(), '2026-12-04T00:05:00Z', { keep: 'today' })).toMatchObject({
      copied: 0,
    })
    await keep(prices(), '2026-12-04T00:05:00Z')
    expect(builds).toContain(midnights(4)[0])
  })

  it('stops at its budget and goes on from there', async () => {
    expect(await keep(prices(), '2026-12-04T10:00:00Z', { budgetMs: 0 })).toMatchObject({
      status: 'more',
      left: 3,
    })
    expect(await keep(prices(), '2026-12-04T10:05:00Z')).toMatchObject({ status: 'done', built: 3 })
  })

  it('answers from the old set until a raised rev is whole', async () => {
    await keep(prices(1), '2026-12-04T10:00:00Z')
    const failing: Publishable = {
      ...prices(2),
      build: async (_db, ctx) => {
        if (ctx.at === midnights(4)[0]) throw new Error('no')
        return prices().build(_db, ctx)
      },
    }
    expect(await keep(failing, '2026-12-04T10:05:00Z')).toMatchObject({
      status: 'more',
      failed: [expect.stringContaining('prices at 2026-12-04')],
    })
    expect((await index()).kept!.rev).toBe(1)
    await keep(prices(2), '2026-12-04T10:10:00Z')
    expect(await index()).toEqual({ kept: { rev: 2, at: midnights(2, 3, 4) } })
  })
})
