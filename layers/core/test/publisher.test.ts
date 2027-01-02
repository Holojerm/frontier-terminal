// What a reader of the published files relies on: a run stores only what changed, swaps one
// manifest, keeps the last good files when a build fails, and never publishes a partial first set.

import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'

import { fixtureText } from '#layers/core/test/pipeline/fixtures'
import { memoryStore, wipeStore } from '#layers/core/test/pipeline/harness'

const bucket = env.BLOB as unknown as PublishBucket
const sourcesYaml = fixtureText('sources.yaml')

let clock = Date.parse('2026-12-20T12:00:00.000Z')
let epochs = 0
let epoch = ''

const run = (payloads: readonly Publishable[], over: Partial<PublishDeps> = {}) =>
  publish({
    db,
    bucket,
    lock: memoryStore(),
    epoch,
    sourcesYaml,
    payloads,
    now: () => new Date((clock += 1000)),
    ...over,
  })

/** A poll finished at `at`, which is what moves the terminal stamp. */
const poll = (at: string) =>
  db.insert(schema.sourceRuns).values({
    id: `run-${at}`,
    scope: 'fast',
    source_id: 'openai-status',
    started_at: at,
    status: 'unchanged',
    added: 0,
    removed: 0,
    modified: 0,
    source_url: 'https://status.openai.com',
  } as typeof schema.sourceRuns.$inferInsert)

const read = async (name: string, key = SINGLE_FILE) => {
  const { manifest } = (await readManifest(bucket, epoch))!
  const set = setOf(manifest, async (hash) => (await bucket.get(fileKey(hash)))!.text())
  return set.file<Record<string, unknown>>(name, key)
}

const rows = { value: 1 }
const prices: Publishable = {
  name: 'prices',
  build: async (_db, ctx) => ({
    [SINGLE_FILE]: {
      as_of: ctx.as_of,
      computed_at: ctx.now().toISOString(),
      rows: rows.value,
      nested: { as_of: ctx.as_of },
      source: { as_of: '2020-01-01' },
    },
  }),
}

beforeEach(async () => {
  await wipeStore()
  epoch = `test-${++epochs}`
  rows.value = 1
  await poll('2026-12-20T11:00:00.000Z')
})

describe('a publish run', () => {
  it('does nothing until a stamp moves', async () => {
    expect(await run([prices])).toMatchObject({ status: 'published', runs: [{ stored: 1 }] })
    expect(await run([prices])).toEqual({ status: 'current' })
  })

  it('stores no file for a poll that changed nothing, and still moves as_of', async () => {
    await run([prices])
    await poll('2026-12-20T11:30:00.000Z')
    expect(await run([prices])).toMatchObject({ status: 'published', runs: [{ stored: 0 }] })
    expect(await read('prices')).toMatchObject({
      as_of: '2026-12-20T11:30:00.000Z',
      rows: 1,
      nested: { as_of: '2026-12-20T11:30:00.000Z' },
      // Its own date, not the poll's.
      source: { as_of: '2020-01-01' },
    })
  })

  it('moves a payload the poll does not rebuild to the new as_of too', async () => {
    let builds = 0
    const alerts: Publishable = {
      name: 'alerts',
      stamp: async () => 'same',
      ownStampOnly: true,
      build: async (_db, ctx) => ({ index: { as_of: ctx.as_of, n: ++builds } }),
    }
    await run([alerts, prices])
    await poll('2026-12-20T11:30:00.000Z')
    await run([alerts, prices])
    expect(builds).toBe(1)
    expect(await read('alerts', 'index')).toEqual({ as_of: '2026-12-20T11:30:00.000Z', n: 1 })
  })

  it('keeps the last good files when a build throws, and tries again next run', async () => {
    let broken = false
    const flaky: Publishable = {
      name: 'flaky',
      build: async (...args) => {
        if (broken) throw new Error('D1 is overloaded')
        return prices.build(...args)
      },
    }
    await run([flaky])
    broken = true
    await poll('2026-12-20T11:30:00.000Z')
    expect(await run([flaky])).toMatchObject({ runs: [{ error: 'D1 is overloaded' }] })
    expect(await read('flaky')).toMatchObject({ as_of: '2026-12-20T11:00:00.000Z', rows: 1 })
    expect((await readManifest(bucket, epoch))!.manifest.payloads.flaky!.failed).toBeDefined()

    broken = false
    expect(await run([flaky])).toMatchObject({ status: 'published', runs: [{ name: 'flaky' }] })
    expect((await readManifest(bucket, epoch))!.manifest.payloads.flaky!.failed).toBeUndefined()
  })

  it('publishes no first manifest with a payload missing', async () => {
    const broken: Publishable = {
      name: 'broken',
      build: async () => {
        throw new Error('no such column')
      },
    }
    await expect(run([prices, broken])).rejects.toThrow('broken has never built')
    expect(await readManifest(bucket, epoch)).toBeNull()
  })

  it('drops its work when another run replaced the manifest first', async () => {
    await run([prices])
    await poll('2026-12-20T11:30:00.000Z')
    const slow: Publishable = {
      ...prices,
      build: async (...args) => {
        rows.value = 2
        await run([prices])
        rows.value = 1
        return prices.build(...args)
      },
    }
    expect(await run([slow])).toMatchObject({ status: 'superseded' })
    expect(await read('prices')).toMatchObject({ rows: 2 })
  })

  it('leaves it to the run that holds the lease', async () => {
    const lock = memoryStore()
    await lock.put(PUBLISH_LOCK.key, 'publish#other', 600)
    expect(await run([prices], { lock })).toEqual({ status: 'held' })
  })
})

describe('sharded', () => {
  it('puts every member where shardOf looks, and keeps the empty shards', () => {
    const files = sharded(
      ['model:openai:gpt-5', 'model:xai:grok-4.7:standard'].map((k) => [k, { k }] as const),
      8,
    )
    expect(Object.keys(files)).toHaveLength(8)
    for (const k of ['model:openai:gpt-5', 'model:xai:grok-4.7:standard']) {
      expect(files[shardOf(k, 8)]![k]).toEqual({ k })
    }
  })
})

describe('a new build’s first run', () => {
  it('does not store again what the last build’s set already holds', async () => {
    rows.value = 77
    await run([prices])
    epoch = `test-${++epochs}`
    expect(await run([prices])).toMatchObject({ status: 'published', runs: [{ stored: 0 }] })
    expect(await read('prices')).toMatchObject({ rows: 77 })
  })
})

describe('the sweep', () => {
  const DAY = 24 * 60 * 60_000
  const filesStored = async () =>
    (await bucket.list({ prefix: `${PUBLISHED_PREFIX}/files/` })).objects.map((o) => o.key)

  it('keeps what a manifest names and what is new, and deletes the rest', async () => {
    // Content no other test's manifest names.
    rows.value = 41
    await run([prices])
    const replaced = (await readManifest(bucket, epoch))!.manifest.payloads.prices!.files['']!
    rows.value = 42
    await poll('2026-12-20T11:30:00.000Z')
    await run([prices])
    const named = (await readManifest(bucket, epoch))!.manifest.payloads.prices!.files['']!

    await sweepPublished(bucket, epoch, new Date())
    expect(await filesStored()).toContain(fileKey(replaced))

    await sweepPublished(bucket, epoch, new Date(Date.now() + 2 * DAY))
    expect(await filesStored()).not.toContain(fileKey(replaced))
    expect(await filesStored()).toContain(fileKey(named))
  })

  it('keeps another build’s set for two weeks, and its own for ever', async () => {
    await run([prices])
    const other = epoch
    epoch = `test-${++epochs}`
    rows.value = 3
    await run([prices])
    await sweepPublished(bucket, epoch, new Date(Date.now() + 2 * DAY))
    expect(await readManifest(bucket, other)).not.toBeNull()
    await sweepPublished(bucket, epoch, new Date(Date.now() + 20 * DAY))
    expect(await readManifest(bucket, other)).toBeNull()
    expect(await readManifest(bucket, epoch)).not.toBeNull()
  })
})
