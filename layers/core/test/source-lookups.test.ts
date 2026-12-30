import { beforeEach, describe, expect, it, vi } from 'vitest'

import { wipeStore } from './pipeline/harness'

// The per-source lookups every SKU's payload shares: read once, then again as soon as any
// source is written, including one that lands late in a tick whose stamp already moved.

const TICK = '2026-12-30T00:09:43.525Z'

const run = (source_id: string, started_at: string) =>
  insertRows(db, 'source_runs', [
    {
      id: `${source_id}:${started_at}`,
      scope: 'fast',
      source_id,
      started_at,
      status: 'ok',
      detail: null,
      snapshot_id: `${source_id}:${started_at}`,
      added: 0,
      removed: 0,
      modified: 0,
      source_url: `https://example.com/${source_id}`,
    },
  ])

const snapshot = (source_id: string, fetched_at: string) =>
  insertRows(db, 'snapshots', [
    {
      id: `${source_id}:${fetched_at}`,
      source_id,
      source_url: `https://example.com/${source_id}`,
      fetched_at,
      http_status: 200,
      content_hash: 'a'.repeat(64),
      bytes: 1,
      raw_key: `snapshots/${source_id}/${fetched_at}`,
    },
  ])

async function poll(source_id: string, at: string) {
  await snapshot(source_id, at)
  await run(source_id, at)
}

describe('keptSourceLookups', () => {
  beforeEach(async () => {
    await wipeStore()
    await poll('one', '2026-12-29T23:54:00.000Z')
    await poll('two', '2026-12-29T23:54:00.000Z')
  })

  const counted = () => {
    const read = vi.fn((d: typeof db) => readSourceLookups(d))
    return { read, lookups: keptSourceLookups(read) }
  }

  it('reads the store once however many payloads ask', async () => {
    const { read, lookups } = counted()
    const first = await lookups(db)
    for (let i = 0; i < 20; i++) expect(await lookups(db)).toBe(first)
    expect(read).toHaveBeenCalledTimes(1)
    expect(first).toEqual(await readSourceLookups(db))
    expect(first.firsts).toHaveLength(2)
  })

  it('reads again for a source that lands after the poll stamp has moved', async () => {
    const { read, lookups } = counted()
    await poll('one', TICK)
    const early = await lookups(db)
    expect(early.reads.get('two')).toBe('2026-12-29T23:54:00.000Z')
    const stamp = (await terminalStamps(db)).key

    await poll('two', TICK)
    expect((await terminalStamps(db)).key).toBe(stamp)
    expect((await lookups(db)).reads.get('two')).toBe(TICK)
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('keeps nothing from a read that failed', async () => {
    const { read, lookups } = counted()
    read.mockRejectedValueOnce(new Error('D1 DB is overloaded'))
    await expect(lookups(db)).rejects.toThrow('overloaded')
    expect((await lookups(db)).reads.size).toBe(2)
  })
})
