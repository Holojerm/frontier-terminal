// In the seconds after the stamp moves, a route's previous payload answers a
// miss and the new one is computed behind the response, once per isolate. On
// 2026-12-09 every reader in those seconds was a recompute, and D1 refused them.

import { describe, expect, it } from 'vitest'

function mapStore(latency: Record<string, number> = {}) {
  const map = new Map<string, unknown>()
  const store: CacheStore = {
    get: async (key) => {
      if (latency[key]) await new Promise((r) => setTimeout(r, latency[key]))
      return map.get(key) ?? null
    },
    set: async (key, value) => {
      map.set(key, value)
    },
  }
  return { store, map }
}

/** A request's waitUntil: what ran behind the response, awaited by `settled`. */
function deferred() {
  const pending: Promise<unknown>[] = []
  return {
    defer: (promise: Promise<unknown>) => void pending.push(promise),
    settled: () => Promise.all(pending),
    count: () => pending.length,
  }
}

let stamps = 0
/** A stamp no other test has shown this isolate, so each test opens its own window. */
const freshStamp = () => `stand-in-${++stamps}`

const NAME = 'overview@abc'
const LAST_GOOD = lastGoodKey(NAME)

/** One request for `stamp` at `at`: a compute in the request, and one behind the response. */
function request<T>(
  store: CacheStore,
  stamp: string,
  at: number,
  compute: { inRequest: () => Promise<T>; behind?: () => Promise<T> },
  waitUntil = deferred(),
) {
  let stoodIn = false
  const value = cachedTerminal(store, NAME, stamp, compute.inRequest, {
    lastGood: LAST_GOOD,
    defer: waitUntil.defer,
    now: () => at,
    hedgeMs: 20,
    standIn: compute.behind
      ? { compute: compute.behind, onServed: () => void (stoodIn = true) }
      : undefined,
  })
  return value.then((v) => ({ value: v, stoodIn, waitUntil }))
}

const never = async (): Promise<never> => {
  throw new Error('computed in the request')
}

describe('a miss inside the window after the stamp moved', () => {
  it('is answered with the previous payload, and this stamp’s is stored behind the response', async () => {
    const { store, map } = mapStore()
    const [t1, t2] = [freshStamp(), freshStamp()]
    const old = { as_of: 'a' }
    const first = await request(store, t1, 0, { inRequest: async () => old, behind: never })
    expect(first).toMatchObject({ value: old, stoodIn: false })
    await first.waitUntil.settled()

    let finish!: () => void
    const computing = new Promise<void>((resolve) => (finish = resolve))
    const served = await request(store, t2, 60_000, {
      inRequest: never,
      behind: async () => {
        await computing
        return { as_of: 'b' }
      },
    })
    expect(served).toMatchObject({ value: old, stoodIn: true })
    // The reader has its answer while t2 is still being computed.
    expect(map.has(terminalCacheKey(NAME, t2))).toBe(false)
    finish()
    await served.waitUntil.settled()
    expect(map.get(terminalCacheKey(NAME, t2))).toEqual({ as_of: 'b' })
    expect(map.get(LAST_GOOD)).toEqual({ key: terminalCacheKey(NAME, t2), at: 60_000 })

    // The next reader gets this stamp's payload, with no compute at all.
    const next = await request(store, t2, 61_000, { inRequest: never, behind: never })
    expect(next).toMatchObject({ value: { as_of: 'b' }, stoodIn: false })
  })

  it('computes once per isolate however many readers arrive', async () => {
    const { store } = mapStore()
    const [t1, t2] = [freshStamp(), freshStamp()]
    await (await request(store, t1, 0, { inRequest: async () => 'old' })).waitUntil.settled()

    let computes = 0
    let finish!: () => void
    const held = new Promise<void>((resolve) => (finish = resolve))
    const behind = async () => {
      computes++
      await held
      return 'new'
    }
    const waitUntil = deferred()
    const readers = await Promise.all(
      Array.from({ length: 12 }, () =>
        request(store, t2, 1000, { inRequest: never, behind }, waitUntil),
      ),
    )
    expect(readers.every((r) => r.value === 'old' && r.stoodIn)).toBe(true)
    finish()
    await waitUntil.settled()
    expect(computes).toBe(1)
  })

  it('computes in the request when the route has no previous payload', async () => {
    const { store } = mapStore()
    const served = await request(store, freshStamp(), 0, {
      inRequest: async () => 'new',
      behind: never,
    })
    expect(served).toMatchObject({ value: 'new', stoodIn: false })
  })

  it('computes in the request when the previous payload is older than STAND_IN_MAX_AGE_MS', async () => {
    const { store } = mapStore()
    const [t1, t2] = [freshStamp(), freshStamp()]
    await (await request(store, t1, 0, { inRequest: async () => 'old' })).waitUntil.settled()
    const served = await request(store, t2, STAND_IN_MAX_AGE_MS + 1, {
      inRequest: async () => 'new',
      behind: never,
    })
    expect(served).toMatchObject({ value: 'new', stoodIn: false })
  })

  it('never uses a pointer written without a time, which says nothing of its age', async () => {
    const { store, map } = mapStore()
    const t1 = terminalCacheKey(NAME, freshStamp())
    map.set(t1, 'old')
    map.set(LAST_GOOD, { key: t1 })
    const served = await request(store, freshStamp(), 0, {
      inRequest: async () => 'new',
      behind: never,
    })
    expect(served).toMatchObject({ value: 'new', stoodIn: false })
  })

  it('a caller with no waitUntil, or that asks for this stamp only, computes in the request', async () => {
    const { store } = mapStore()
    const [t1, t2, t3] = [freshStamp(), freshStamp(), freshStamp()]
    await (await request(store, t1, 0, { inRequest: async () => 'old' })).waitUntil.settled()
    // The cache warm (freshOnly) and a point-in-time request pass no stand-in.
    const warm = await request(store, t2, 1000, { inRequest: async () => 'warm' })
    expect(warm).toMatchObject({ value: 'warm', stoodIn: false })
    // An MCP tool has no request to finish the compute behind.
    let stoodIn = false
    const mcp = await cachedTerminal(store, NAME, t3, async () => 'mcp', {
      lastGood: LAST_GOOD,
      now: () => 2000,
      standIn: { compute: never, onServed: () => void (stoodIn = true) },
    })
    expect(mcp).toBe('mcp')
    expect(stoodIn).toBe(false)
  })
})

describe('a miss once the window has passed', () => {
  it('is computed in the request, so a quiet route never keeps serving its last payload', async () => {
    const { store } = mapStore()
    const [t1, t2] = [freshStamp(), freshStamp()]
    await (await request(store, t1, 0, { inRequest: async () => 'old' })).waitUntil.settled()
    // The isolate first sees t2 here, on another route's request.
    expect(stampAgeMs(t2, 10_000)).toBe(0)
    const served = await request(store, t2, 10_000 + STAND_IN_WINDOW_MS, {
      inRequest: async () => 'new',
      behind: never,
    })
    expect(served).toMatchObject({ value: 'new', stoodIn: false })
  })
})

describe('a slow read of this stamp’s entry inside the window', () => {
  it('is raced against the previous payload, not a recompute, and a late hit computes nothing', async () => {
    const [t1, t2] = [freshStamp(), freshStamp()]
    // A data center that has not read t2's key yet: the warm stored it elsewhere.
    const { store, map } = mapStore({ [terminalCacheKey(NAME, t2)]: 80 })
    await (await request(store, t1, 0, { inRequest: async () => 'old' })).waitUntil.settled()
    map.set(terminalCacheKey(NAME, t2), 'warmed')

    const served = await request(store, t2, 1000, { inRequest: never, behind: never })
    expect(served).toMatchObject({ value: 'old', stoodIn: true })
    // `never` would reject here if the late hit had been recomputed.
    await served.waitUntil.settled()
    expect(map.get(terminalCacheKey(NAME, t2))).toBe('warmed')
  })

  it('computes in the request when neither is stored', async () => {
    const t1 = freshStamp()
    const { store } = mapStore({ [terminalCacheKey(NAME, t1)]: 80 })
    const served = await request(store, t1, 0, { inRequest: async () => 'new', behind: never })
    expect(served).toMatchObject({ value: 'new', stoodIn: false })
  })
})

describe('the compute behind the response', () => {
  it('stores nothing when it fails or finds no slot, and the next reader tries again', async () => {
    const { store, map } = mapStore()
    const [t1, t2] = [freshStamp(), freshStamp()]
    await (await request(store, t1, 0, { inRequest: async () => 'old' })).waitUntil.settled()

    const refused = await request(store, t2, 1000, {
      inRequest: never,
      behind: async () => {
        throw new Error('D1_ERROR: D1 DB is overloaded.')
      },
    })
    expect(refused).toMatchObject({ value: 'old', stoodIn: true })
    await refused.waitUntil.settled()
    expect(map.has(terminalCacheKey(NAME, t2))).toBe(false)

    const busy = await request(store, t2, 2000, {
      inRequest: never,
      behind: async () => {
        throw new SlotUnavailable()
      },
    })
    await busy.waitUntil.settled()
    expect(map.has(terminalCacheKey(NAME, t2))).toBe(false)

    const third = await request(store, t2, 3000, { inRequest: never, behind: async () => 'new' })
    expect(third).toMatchObject({ value: 'old', stoodIn: true })
    await third.waitUntil.settled()
    expect(map.get(terminalCacheKey(NAME, t2))).toBe('new')
  })
})

describe('withBackgroundSlot', () => {
  const clock = () => {
    let t = 0
    return {
      now: () => t,
      sleep: async (ms: number) => {
        t += ms
        await new Promise((r) => setTimeout(r, 0))
      },
    }
  }

  it('runs while fewer than BACKGROUND_SLOTS computes hold a slot, and gives up otherwise', async () => {
    const gates = Array.from({ length: BACKGROUND_SLOTS }, () => {
      let open!: () => void
      const opened = new Promise<void>((resolve) => (open = resolve))
      return { opened, open }
    })
    // Readers' computes hold the slots a background compute may use.
    const readers = gates.map((g) => withComputeSlot(() => g.opened))
    await expect(withBackgroundSlot(async () => 'ran', clock())).rejects.toMatchObject({
      skipped: true,
    })
    gates.forEach((g) => g.open())
    await Promise.all(readers)
    expect(await withBackgroundSlot(async () => 'ran', clock())).toBe('ran')
  })
})
