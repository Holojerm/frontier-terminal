// The warm cron runs every five minutes, so its quiet tick must stay quiet,
// and a failure must leave the key cold enough to be retried.

import { describe, expect, it } from 'vitest'

function deps(overrides: Partial<WarmDeps> = {}) {
  const map = new Map<string, unknown>()
  const rendered: string[] = []
  const store: CacheStore = {
    get: async (key) => map.get(key) ?? null,
    set: async (key, value) => {
      map.set(key, value)
    },
  }
  const d: WarmDeps = {
    store,
    build: 'abc',
    stamp: async () => 's1',
    render: async (path) => {
      rendered.push(path)
      return 200
    },
    ...overrides,
  }
  return { d, map, rendered }
}

describe('warmCaches', () => {
  it('renders every path once, then does nothing until the stamp moves', async () => {
    const { d, rendered } = deps()
    const first = await warmCaches(d, ['/', '/prices', '/hiring', '/revenue'])
    expect(first).toMatchObject({ status: 'warmed', pages: 4, failed: [] })
    expect([...rendered].sort()).toEqual(['/', '/hiring', '/prices', '/revenue'])

    expect(await warmCaches(d, ['/'])).toEqual({ status: 'already-warm', stamp: 's1' })
    expect(rendered).toHaveLength(4)

    const moved = await warmCaches({ ...d, stamp: async () => 's2' }, ['/'])
    expect(moved.status).toBe('warmed')
    expect(rendered).toHaveLength(5)
  })

  it('goes again when a poll moves the stamp mid-warm', async () => {
    let stamp = 's1'
    const { d, rendered } = deps({
      stamp: async () => stamp,
      render: async (path) => {
        rendered.push(path)
        stamp = 's2'
        return 200
      },
    })
    const result = await warmCaches({ ...d, render: d.render }, ['/'])
    expect(result).toMatchObject({ status: 'warmed', stamp: 's2' })
    expect(rendered).toEqual(['/', '/'])
  })

  it('treats a new build as a new key', () => {
    expect(warmMarkerKey('a', 's1')).not.toBe(warmMarkerKey('b', 's1'))
    expect(warmMarkerKey('a', null)).toBe('cache-warm:a:never-polled')
  })

  it('leaves the marker unset when a page fails, so the next tick retries', async () => {
    const { d, map } = deps({
      render: async (path) => {
        if (path === '/hiring') throw new Error('d1 down')
        return path === '/prices' ? 503 : 200
      },
    })
    const result = await warmCaches(d, ['/', '/prices', '/hiring'])
    expect(result).toMatchObject({
      status: 'warmed',
      failed: expect.arrayContaining(['/prices', '/hiring']),
    })
    expect(map.has(warmMarkerKey('abc', 's1'))).toBe(false)
  })
})

describe('warmedStatus', () => {
  const response = (status: number, headers: Record<string, string> = {}) =>
    new Response('', { status, headers })

  it('counts a 200 with a failed data request as a failure', async () => {
    // The HTML cache refused that page, so a marker would leave it cold (and
    // wrong, before the cache refused it) until the next poll.
    const degraded = response(200, { [DEGRADED_HEADER]: '1' })
    expect(warmedStatus(degraded)).not.toBe(200)

    const { d, map } = deps({ render: async () => warmedStatus(degraded) })
    expect(await warmCaches(d, ['/'])).toMatchObject({ status: 'warmed', failed: ['/'] })
    expect(map.has(warmMarkerKey('abc', 's1'))).toBe(false)
  })

  it('passes every other status through', () => {
    expect(warmedStatus(response(200))).toBe(200)
    expect(warmedStatus(response(404))).toBe(404)
    expect(warmedStatus(response(503, { [DEGRADED_HEADER]: '1' }))).toBe(503)
  })
})

describe('warmCaches backs off', () => {
  it('renders nothing while a poll holds the lock, and warms once it is free', async () => {
    let polling = true
    const { d, rendered } = deps({ pollRunning: async () => polling })
    expect(await warmCaches(d, ['/'])).toEqual({
      status: 'skipped',
      reason: 'poll-running',
      stamp: 's1',
    })
    expect(rendered).toEqual([])

    polling = false
    expect((await warmCaches(d, ['/'])).status).toBe('warmed')
  })

  it('leaves the warm to the poll a tick is about to start', async () => {
    const { d, map, rendered } = deps({ pollDue: true })
    expect(await warmCaches(d, ['/'])).toEqual({
      status: 'skipped',
      reason: 'poll-due',
      stamp: 's1',
    })
    expect(rendered).toEqual([])
    // Unclaimed, so the poll's own warm is not turned away by the lease.
    expect(map.size).toBe(0)
  })

  it('stops between pages when a poll starts mid-warm, and leaves the marker unset', async () => {
    let polling = false
    const rendered: string[] = []
    const { d, map } = deps({
      pollRunning: async () => polling,
      render: async (path) => {
        rendered.push(path)
        polling = true
        return 200
      },
    })
    const paths = Array.from({ length: 20 }, (_, i) => `/p${i}`)
    expect(await warmCaches(d, paths)).toEqual({
      status: 'skipped',
      reason: 'poll-running',
      stamp: 's1',
    })
    // At most the pages already in hand when the poll took the lock.
    expect(rendered.length).toBeLessThanOrEqual(WARM_CONCURRENCY)
    expect(map.has(warmMarkerKey('abc', 's1'))).toBe(false)
  })

  it('leaves a (build, stamp) to whichever isolate claimed it first', async () => {
    const { d, map, rendered } = deps()
    map.set(warmLeaseKey('abc', 's1'), true)
    expect(await warmCaches(d, ['/'])).toEqual({ status: 'skipped', reason: 'leased', stamp: 's1' })
    expect(rendered).toEqual([])
  })

  it('claims the stamp before rendering, with a TTL that lapses before the next tick', async () => {
    const ttls = new Map<string, number | undefined>()
    const { d } = deps()
    const store: CacheStore = {
      get: d.store.get,
      set: async (key, value, opts) => {
        ttls.set(key, opts?.ttl)
        return d.store.set(key, value, opts)
      },
    }
    await warmCaches({ ...d, store }, ['/'])
    expect(ttls.get(warmLeaseKey('abc', 's1'))).toBe(WARM_LEASE_TTL_SECONDS)
    expect(WARM_LEASE_TTL_SECONDS).toBeGreaterThanOrEqual(60)
    expect(WARM_LEASE_TTL_SECONDS).toBeLessThan(300)
  })
})

describe('warmPaths', () => {
  it('dedupes and drops anything that is not a plain path', () => {
    expect(
      warmPaths([{ path: '/' }, { path: '/' }, { path: '/x?y=1' }, { path: 'https://a/b' }]),
    ).toEqual(['/'])
  })
})

// Nearly every poll moves the stamp, so the warm renders only what readers open.
describe('warm demand', () => {
  it('warms the front page and the enumerable pages readers opened, never a path off the list', () => {
    const all = ['/', '/prices', '/hiring', '/labs/openai']
    expect(demandedPaths(all, [])).toEqual(['/'])
    expect(demandedPaths(all, ['/labs/openai', '/hiring', '/alerts/abc', '/made-up'])).toEqual([
      '/',
      '/hiring',
      '/labs/openai',
    ])
  })

  it('round-trips a path through its KV key, whatever prefix the listing carries', () => {
    const key = warmDemandKey('/labs/openai/tear-sheet')
    expect(key).not.toMatch(/\/|:.*:/)
    expect(demandFromKeys([key, `base:${key}`, 'other:key'])).toEqual([
      '/labs/openai/tear-sheet',
      '/labs/openai/tear-sheet',
    ])
  })

  it('records a page once per interval per isolate, and keeps its memory bounded', () => {
    const seen = new Map<string, number>()
    expect(shouldRecordDemand(seen, '/prices', 0)).toBe(true)
    expect(shouldRecordDemand(seen, '/prices', WARM_DEMAND_RECORD_EVERY_MS - 1)).toBe(false)
    expect(shouldRecordDemand(seen, '/prices', WARM_DEMAND_RECORD_EVERY_MS)).toBe(true)

    for (let i = 0; i < WARM_DEMAND_SEEN_MAX + 10; i++) shouldRecordDemand(seen, `/alerts/${i}`, 0)
    expect(seen.size).toBeLessThanOrEqual(WARM_DEMAND_SEEN_MAX)
  })

  it('lists the demand only once a pass has claimed the stamp', async () => {
    const { d, rendered } = deps()
    let listed = 0
    const list = async () => {
      listed++
      return ['/', '/prices']
    }
    expect(await warmCaches(d, list)).toMatchObject({ status: 'warmed', pages: 2 })
    expect(listed).toBe(1)
    expect([...rendered].sort()).toEqual(['/', '/prices'])

    expect(await warmCaches(d, list)).toEqual({ status: 'already-warm', stamp: 's1' })
    expect(listed).toBe(1)
  })
})
