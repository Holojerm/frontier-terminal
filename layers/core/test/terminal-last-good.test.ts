// While D1 refuses reads, a payload route answers with the last payload a
// compute stored for it, and with nothing else: not for a bug, not for a 4xx,
// not for a point-in-time request, and never stored under the new stamp.

import { describe, expect, it } from 'vitest'

function mapStore() {
  const map = new Map<string, unknown>()
  const store: CacheStore = {
    get: async (key) => map.get(key) ?? null,
    set: async (key, value) => {
      map.set(key, value)
    },
  }
  return { store, map }
}

/** A query that fails the way D1 did on 2026-12-09, behind drizzle's wrapper. Not the overload form, which waits before its retry. */
const d1Down = async (): Promise<never> => {
  throw Object.assign(new Error('Failed query: select max("started_at") from "source_runs"'), {
    cause: new Error('D1_ERROR: Network connection lost.'),
  })
}

const NAME = 'overview@abc'
const LAST_GOOD = lastGoodKey(NAME)

/** What terminalPayload does for one stamp: the stamp-keyed cache inside the fallback. */
function serve<T>(store: CacheStore, stamp: string, query: () => Promise<T>) {
  return freshOrLastGood(store, LAST_GOOD, () =>
    cachedTerminal(store, NAME, stamp, withDatabaseFault(query), { lastGood: LAST_GOOD }),
  )
}

describe('freshOrLastGood', () => {
  it('answers a D1 fault with the previous stamp’s payload, older as_of and all', async () => {
    const { store } = mapStore()
    const good = { as_of: '2026-12-09T14:00:00.000Z', labs: 9 }
    expect(await serve(store, 't1', async () => good)).toEqual({ value: good })

    // The poll moved the stamp, so t2 has no entry, and D1 refuses the recompute.
    const served = await serve(store, 't2', d1Down)
    expect(served.value).toEqual(good)
    expect(served.fault).toMatchObject({ statusCode: 503, message: 'Database unavailable' })
    expect(payloadAsOf(served.value)).toBe('2026-12-09T14:00:00.000Z')
  })

  it('answers a failed stamp read too, before any key is known', async () => {
    const { store } = mapStore()
    await serve(store, 't1', async () => ({ as_of: 'a' }))
    // terminal-handler.ts › liveStamp throws this shape.
    const stampDown = () =>
      d1Down().catch((cause: unknown) => {
        throw createError({ statusCode: 503, message: 'Database unavailable', cause })
      })
    const served = await freshOrLastGood(store, LAST_GOOD, stampDown)
    expect(served.value).toEqual({ as_of: 'a' })
    expect(served.fault).toBeDefined()
  })

  it('stores nothing under the new stamp, so the next request computes it', async () => {
    const { store, map } = mapStore()
    await serve(store, 't1', async () => ({ as_of: 'a' }))
    await serve(store, 't2', d1Down)

    expect(map.has(terminalCacheKey(NAME, 't2'))).toBe(false)
    expect(map.get(LAST_GOOD)).toMatchObject({ key: terminalCacheKey(NAME, 't1') })

    // D1 is back: t2 is computed, stored, and becomes the last good entry.
    const fresh = await serve(store, 't2', async () => ({ as_of: 'b' }))
    expect(fresh).toEqual({ value: { as_of: 'b' } })
    expect(map.get(LAST_GOOD)).toMatchObject({ key: terminalCacheKey(NAME, 't2') })
  })

  it('throws a bug in our code and a 4xx unchanged, with a good entry on hand', async () => {
    const { store } = mapStore()
    await serve(store, 't1', async () => ({ as_of: 'a' }))

    const bug = new TypeError('x is undefined')
    await expect(
      serve(store, 't2', async () => {
        throw bug
      }),
    ).rejects.toBe(bug)

    const notFound = createError({ statusCode: 404, message: 'No such alert' })
    await expect(
      serve(store, 't2', async () => {
        throw notFound
      }),
    ).rejects.toBe(notFound)

    // A 503 that is not the database's, and a 4xx whose message looks like a query's.
    const busy = createError({ statusCode: 503, message: 'Upstream busy' })
    await expect(freshOrLastGood(store, LAST_GOOD, () => Promise.reject(busy))).rejects.toBe(busy)
    const bad = createError({ statusCode: 400, message: 'Failed query: as_of is before 2025' })
    await expect(freshOrLastGood(store, LAST_GOOD, () => Promise.reject(bad))).rejects.toBe(bad)
  })

  it('throws the 503 when no entry is left to serve', async () => {
    const { store, map } = mapStore()
    await expect(serve(store, 't1', d1Down)).rejects.toMatchObject({ statusCode: 503 })

    // The pointer outlived its entry (KV expired it): still a 503, never a guess.
    map.set(LAST_GOOD, { key: terminalCacheKey(NAME, 't0') })
    await expect(serve(store, 't1', d1Down)).rejects.toMatchObject({ statusCode: 503 })
  })

  it('throws the 503 when the store cannot be read either', async () => {
    const broken: CacheStore = {
      get: async () => {
        throw new Error('kv down')
      },
      set: async () => {},
    }
    await expect(serve(broken, 't1', d1Down)).rejects.toMatchObject({ statusCode: 503 })
  })

  it('never falls back to or from a point-in-time entry', async () => {
    const { store, map } = mapStore()
    // terminalPayloadAt stores under its own name and passes no lastGood.
    const asOfName = `${NAME}:|as_of=2026-06-01T00:00:00.000Z`
    await cachedTerminal(store, asOfName, 't1', async () => ({ point_in_time: true }))
    expect(map.has(LAST_GOOD)).toBe(false)
    expect(map.has(lastGoodKey(asOfName))).toBe(false)

    // So the live route has nothing to fall back to, and the as_of route never asks.
    await expect(serve(store, 't2', d1Down)).rejects.toMatchObject({ statusCode: 503 })
    await expect(
      cachedTerminal(store, asOfName, 't2', withDatabaseFault(d1Down)),
    ).rejects.toMatchObject({ statusCode: 503 })
  })

  it('keeps one pointer per input, so a filtered payload never answers for another', async () => {
    const { store } = mapStore()
    const forLab = (lab: string, stamp: string, query: () => Promise<unknown>) => {
      const name = `alerts@abc:${lab}`
      return freshOrLastGood(store, lastGoodKey(name), () =>
        cachedTerminal(store, name, stamp, withDatabaseFault(query), {
          lastGood: lastGoodKey(name),
        }),
      )
    }
    await forLab('openai', 't1', async () => ({ lab: 'openai' }))
    await expect(forLab('anthropic', 't2', d1Down)).rejects.toMatchObject({ statusCode: 503 })
    expect((await forLab('openai', 't2', d1Down)).value).toEqual({ lab: 'openai' })
  })
})

describe('a variant with an input and a stamp', () => {
  // /api/ground-truth: `lab` is the input, reportedStamp the stamp read.
  const GROUND_TRUTH = 'ground-truth@abc'
  const named = (variant: string) => `${GROUND_TRUTH}${variant ? `:${variant}` : ''}`

  /** What terminalPayload does with a variant: the pointer on the input, the stamp read inside the fallback. */
  function serveLab<T>(
    store: CacheStore,
    lab: string,
    stamp: () => Promise<string>,
    query: () => Promise<T>,
  ) {
    const variant: Variant = { input: lab, stamp }
    const lastGood = lastGoodKey(named(variantInput(variant)))
    return freshOrLastGood(store, lastGood, async () => {
      const key = await variantKey(variant, (read) => withDatabaseFault(read)())
      return cachedTerminal(store, named(key), 't1', withDatabaseFault(query), { lastGood })
    })
  }

  it('keys the entry on both and the pointer on the input alone', async () => {
    const { store, map } = mapStore()
    await serveLab(
      store,
      'anthropic',
      async () => 's1',
      async () => ({ as_of: 'a' }),
    )
    await serveLab(
      store,
      '',
      async () => 's1',
      async () => ({ as_of: 'all' }),
    )

    const entry = terminalCacheKey(named('s1:anthropic'), 't1')
    expect(map.get(entry)).toEqual({ as_of: 'a' })
    expect(map.get(lastGoodKey(named('anthropic')))).toMatchObject({ key: entry })
    // No lab: the stamp alone, the key the MCP tool reads, and the route's bare pointer.
    expect(map.get(lastGoodKey(GROUND_TRUTH))).toMatchObject({
      key: terminalCacheKey(named('s1'), 't1'),
    })
  })

  it('answers a failed stamp read with the lab’s last good payload', async () => {
    const { store } = mapStore()
    const good = { as_of: '2026-12-09T14:00:00.000Z', lab: 'anthropic' }
    await serveLab(
      store,
      'anthropic',
      async () => 's1',
      async () => good,
    )

    const served = await serveLab(store, 'anthropic', d1Down, async () => ({ as_of: 'never' }))
    expect(served.value).toEqual(good)
    expect(served.fault).toMatchObject({ statusCode: 503, message: 'Database unavailable' })
  })

  it('keeps the pointer when the stamp moves, so a later fault still finds the entry', async () => {
    const { store, map } = mapStore()
    await serveLab(
      store,
      'anthropic',
      async () => 's1',
      async () => ({ as_of: 'a' }),
    )
    // An article landed: s2 has no entry, and D1 refuses the recompute.
    const served = await serveLab(store, 'anthropic', async () => 's2', d1Down)
    expect(served.value).toEqual({ as_of: 'a' })
    expect(map.has(terminalCacheKey(named('s2:anthropic'), 't1'))).toBe(false)

    // D1 is back: s2 is stored and the same pointer names it.
    await serveLab(
      store,
      'anthropic',
      async () => 's2',
      async () => ({ as_of: 'b' }),
    )
    expect(map.get(lastGoodKey(named('anthropic')))).toMatchObject({
      key: terminalCacheKey(named('s2:anthropic'), 't1'),
    })
  })

  it('never answers one lab with another’s payload, or with the unfiltered one', async () => {
    const { store } = mapStore()
    await serveLab(
      store,
      'openai',
      async () => 's1',
      async () => ({ lab: 'openai' }),
    )
    await serveLab(
      store,
      '',
      async () => 's1',
      async () => ({ lab: null }),
    )

    await expect(serveLab(store, 'anthropic', d1Down, d1Down)).rejects.toMatchObject({
      statusCode: 503,
    })
    expect((await serveLab(store, 'openai', d1Down, d1Down)).value).toEqual({ lab: 'openai' })
    expect((await serveLab(store, '', d1Down, d1Down)).value).toEqual({ lab: null })
  })

  it('reads a bare string as input and a bare read as a stamp', async () => {
    const read = async () => 's1'
    expect(variantInput('anthropic')).toBe('anthropic')
    expect(variantInput(read)).toBe('')
    expect(await variantKey('anthropic', (r) => r())).toBe('anthropic')
    expect(await variantKey(read, (r) => r())).toBe('s1')
  })
})

describe('isDatabaseFault', () => {
  it('is the 503 made from a D1 fault, and nothing else', async () => {
    const thrown = await withDatabaseFault(d1Down)().catch((e: unknown) => e)
    expect(isDatabaseFault(thrown)).toBe(true)
    expect(isDatabaseFault(createError({ statusCode: 503, message: 'Database unavailable' }))).toBe(
      false,
    )
    expect(isDatabaseFault(new Error('D1_ERROR: Network connection lost.'))).toBe(false)
    expect(isDatabaseFault(null)).toBe(false)
  })
})

describe('stale payload stamps', () => {
  it('reads a payload’s own as_of, and names the oldest of several', () => {
    expect(payloadAsOf({ as_of: '2026-12-09T14:00:00.000Z' })).toBe('2026-12-09T14:00:00.000Z')
    expect(payloadAsOf({ as_of: null })).toBeNull()
    expect(payloadAsOf(null)).toBeNull()
    expect(oldestAsOf(['2026-12-09T14:00:00.000Z', null, '2026-12-09T13:00:00.000Z'])).toBe(
      '2026-12-09T13:00:00.000Z',
    )
    expect(oldestAsOf([null])).toBeNull()
    expect(oldestAsOf([])).toBeNull()
  })
})

describe('staleTracker', () => {
  const HOUR = '2026-12-09T14:00:00.000Z'

  it('holds a navigation’s stamps until the next page is drawn', () => {
    const shown = { value: ['2026-12-09T13:00:00.000Z'] as (string | null)[] }
    const tracker = staleTracker(shown)

    // The link was clicked: the last page is still on screen with its notice.
    tracker.begin()
    tracker.note(HOUR)
    expect(shown.value).toEqual(['2026-12-09T13:00:00.000Z'])

    tracker.land()
    expect(shown.value).toEqual([HOUR])
  })

  it('shows none on a fresh page after a stale one', () => {
    const shown = { value: [HOUR] as (string | null)[] }
    const tracker = staleTracker(shown)
    tracker.begin()
    tracker.land()
    expect(shown.value).toEqual([])
  })

  it('adds a late answer to the page on screen', () => {
    const shown = { value: [] as (string | null)[] }
    const tracker = staleTracker(shown)
    tracker.begin()
    tracker.land()
    // A lazy panel, or a refetch after a filter change.
    tracker.note(null)
    expect(shown.value).toEqual([null])
  })

  it('leaves a server render’s list alone until a navigation begins', () => {
    const shown = { value: [HOUR] as (string | null)[] }
    const tracker = staleTracker(shown)
    // Hydration, and a second TerminalPage on one page.
    tracker.land()
    tracker.land()
    expect(shown.value).toEqual([HOUR])
  })

  it('carries a payload with no as_of through the header and back', () => {
    expect(staleHeaderAsOf(staleHeaderValue(null))).toBeNull()
    expect(staleHeaderAsOf(staleHeaderValue(HOUR))).toBe(HOUR)
  })
})
