// D1 failures are reported to KV and moved into `ops_events` later: an insert sent while
// D1 is refusing adds to the load and fails too (#744).

import { env } from 'cloudflare:test'
import { drizzle } from 'drizzle-orm/d1'
import { describe, expect, it } from 'vitest'

import * as schema from '#server/db/schema'

const db = drizzle(env.DB, { schema })

function mapSpool() {
  const map = new Map<string, unknown>()
  const store: SpoolStore = {
    setItem: async (key, value) => void map.set(key, value),
    getItem: async (key) => map.get(key) ?? null,
    getKeys: async (prefix) => [...map.keys()].filter((k) => k.startsWith(prefix)),
    removeItem: async (key) => void map.delete(key),
  }
  return { map, store }
}

describe('ops spool', () => {
  it('keeps an event and moves it into ops_events dated when it happened', async () => {
    const { map, store } = mapSpool()
    const at = new Date('2026-12-21T07:05:11.000Z')
    await spoolOpsEvent(store, { kind: 'server_error', detail: '503 x', path: '/labs/xai' }, at)
    expect(await drainOpsSpool(store, db)).toBe(1)
    const [row] = await db.select().from(schema.opsEvents)
    expect(row).toMatchObject({ kind: 'server_error', detail: '503 x', path: '/labs/xai' })
    expect(row!.createdAt).toEqual(at)
    expect(map.size).toBe(0)
  })

  it('never throws from inside error handling', async () => {
    const down = {
      setItem: async () => {
        throw new Error('kv down')
      },
    }
    await expect(spoolOpsEvent(down, { kind: 'server_error' })).resolves.toBeUndefined()
  })

  it('reports a path once a minute and counts what it held back', () => {
    let clock = 0
    const due = faultThrottle(() => clock)
    expect(due('/api/prices')).toEqual({ held: 0 })
    expect(due('/api/prices')).toBeNull()
    expect(due('/api/prices')).toBeNull()
    expect(due('/api/hiring')).toEqual({ held: 0 })
    clock = FAULT_REPORT_INTERVAL_MS
    expect(due('/api/prices')).toEqual({ held: 2 })
  })
})
