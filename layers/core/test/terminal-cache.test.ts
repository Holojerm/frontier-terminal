import { beforeEach, describe, expect, it } from 'vitest'

// The cache is keyed by the poll tick, so a poll invalidates it by
// construction; and it fails open, so a KV hiccup slows a page rather than
// breaking it.

function mapStore() {
  const map = new Map<string, unknown>()
  const ttls = new Map<string, number | undefined>()
  const store: CacheStore = {
    get: async (key) => map.get(key) ?? null,
    set: async (key, value, opts) => {
      map.set(key, value)
      ttls.set(key, opts?.ttl)
    },
  }
  return { store, map, ttls }
}

beforeEach(async () => {
  await db.delete(schema.sourceRuns)
  await db.delete(schema.sourceStats)
})

const run = (at: string) => ({
  id: `survey:x:${at}`,
  scope: 'survey',
  source_id: 'xai-models-md',
  started_at: at,
  status: 'ok',
  detail: null,
  snapshot_id: null,
  added: 0,
  removed: 0,
  modified: 0,
  source_url: 'https://docs.x.ai/developers/models.md',
})

describe('terminalStamps', () => {
  it('moves the cache key on a judge run, and keeps as_of on the poll', async () => {
    await db.delete(schema.judgeRuns)
    expect(await terminalStamps(db)).toEqual({ poll: null, key: null })
    await insertRows(db, 'source_runs', [run('2026-09-07T10:00:00.000Z')])
    const polled = await terminalStamps(db)
    expect(polled.poll).toBe('2026-09-07T10:00:00.000Z')
    expect(polled.key).toMatch(/^2026-09-07T10:00:00\.000Z\+/)

    await db.insert(schema.judgeRuns).values({
      id: 'judge-1',
      started_at: '2026-09-07T10:20:00.000Z',
      judged_through: '2026-09-07T10:00:00.000Z',
      changes_seen: 1,
      accepted: 1,
      rejected: 0,
      rejection_reason: null,
      source: 'routine',
    })
    const judged = await terminalStamps(db)
    expect(judged.poll).toBe(polled.poll)
    expect(judged.key).not.toBe(polled.key)
    expect(judged.key).toContain('2026-09-07T10:20:00.000Z')

    // The judge writes class-map decisions and claim and track-record verdicts
    // after its judge_runs row (pipeline/judge/submit.ts), and the GDELT
    // backfill adds candidates with no search row: each must move the key on its own.
    const prov = { source_url: 'https://example.com/', fetched_at: '2026-09-07T10:00:00.000Z' }
    await db.insert(schema.classMapDecisions).values({
      id: 'cm-1',
      provider: 'openai',
      class: 'flagship',
      model_slug: 'gpt-x',
      basis: 'b',
      basis_source_id: 'openai-pricing',
      decided_at: '2026-09-07T10:20:30.000Z',
      decided_by: 'judge',
      ...prov,
    })
    const mapped = await terminalStamps(db)
    expect(mapped.key).not.toBe(judged.key)
    await db.insert(schema.claimVerdicts).values({
      id: 'v-1',
      thesis_id: 't',
      claim_id: 'c',
      subject: 's',
      change_id: 'ch',
      provider: 'openai',
      verdict: 'supports',
      rationale: 'r',
      facts: '[]',
      detected_at: '2026-09-07T10:00:00.000Z',
      judged_at: '2026-09-07T10:21:00.000Z',
      ...prov,
    })
    const claimed = await terminalStamps(db)
    expect(claimed.key).not.toBe(mapped.key)
    await db.insert(schema.trackRecordVerdicts).values({
      id: 'tv-1',
      candidate_id: 'cand-1',
      alert_id: 'a',
      same_event: true,
      rationale: 'r',
      judged_at: '2026-09-07T10:22:00.000Z',
      ...prov,
    })
    const rated = await terminalStamps(db)
    expect(rated.key).not.toBe(claimed.key)
    await db.insert(schema.trackRecordCandidates).values({
      id: 'cand-1',
      alert_id: 'a',
      kind: 'press',
      title: 't',
      snippet: null,
      outlet: 'o',
      url: 'https://example.com/a',
      published_at: '2026-09-07T10:00:00.000Z',
      search_id: 'gkg:backfill:x',
      found_at: '2026-09-07T10:23:00.000Z',
      ...prov,
    })
    const found = await terminalStamps(db)
    expect(found.key).not.toBe(rated.key)
    expect(found.poll).toBe(polled.poll)
    await db.delete(schema.judgeRuns)
    await db.delete(schema.classMapDecisions)
    await db.delete(schema.claimVerdicts)
    await db.delete(schema.trackRecordVerdicts)
    await db.delete(schema.trackRecordCandidates)
  })

  it('is the newest started_at of several polls', async () => {
    await insertRows(db, 'source_runs', [
      run('2026-09-07T10:00:00.000Z'),
      run('2026-09-07T16:00:00.000Z'),
    ])
    expect((await terminalStamps(db)).poll).toBe('2026-09-07T16:00:00.000Z')
  })
})

describe('cachedTerminal', () => {
  it('computes once per (name, tick) and serves the stored value after', async () => {
    const { store, map, ttls } = mapStore()
    let computed = 0
    const compute = async () => ({ n: ++computed })

    expect(await cachedTerminal(store, 'overview', 't1', compute)).toEqual({ n: 1 })
    expect(await cachedTerminal(store, 'overview', 't1', compute)).toEqual({ n: 1 })
    expect(computed).toBe(1)
    expect(map.has(terminalCacheKey('overview', 't1'))).toBe(true)
    expect(ttls.get(terminalCacheKey('overview', 't1'))).toBe(TERMINAL_CACHE_TTL_SECONDS)
  })

  it('a new tick is a miss, so a poll invalidates by construction', async () => {
    const { store } = mapStore()
    let computed = 0
    const compute = async () => ({ n: ++computed })
    await cachedTerminal(store, 'prices', 't1', compute)
    expect(await cachedTerminal(store, 'prices', 't2', compute)).toEqual({ n: 2 })
    // Different payloads under the same tick never share an entry.
    expect(await cachedTerminal(store, 'hiring', 't2', compute)).toEqual({ n: 3 })
    expect(terminalCacheKey('alerts', null)).toBe('terminal:alerts:never-polled')
  })

  it('hashes a key KV would refuse, so a long variant still caches', () => {
    // The shape of production's credit-raises key on 2026-12-10: a 40-character
    // build, seven counted stamps, and the poll stamp's ten parts.
    const build = '85c679bb85e8b4c2e8b514634bcb622aff076bc8'
    const stamp = Array.from({ length: 10 }, () => '2026-12-10T21:35:26.139Z').join('+')
    const variant = Array.from({ length: 7 }, (_, i) => `${6358 + i}:2026-12-10T22:35:26.108Z`)
    const name = `credit-raises@${build}:${variant.join(':')}`
    expect(new TextEncoder().encode(`terminal:${name}:${stamp}`).byteLength).toBeGreaterThan(
      KV_KEY_MAX_BYTES,
    )
    const long = terminalCacheKey(name, stamp)
    expect(long).toMatch(/^terminal:credit-raises#[0-9a-f]{64}$/)
    // Still a function of the whole key: the next stamp is a different entry.
    expect(terminalCacheKey(name, `${stamp}x`)).not.toBe(long)
    // A key that fits is left readable.
    expect(terminalCacheKey(`prices@${build}`, stamp)).toBe(`terminal:prices@${build}:${stamp}`)
  })

  it('fails open when the store throws, on read and on write', async () => {
    const broken: CacheStore = {
      get: async () => {
        throw new Error('kv down')
      },
      set: async () => {
        throw new Error('kv down')
      },
    }
    expect(await cachedTerminal(broken, 'overview', 't1', async () => 'fresh')).toBe('fresh')
  })
})

describe('sharedTerminalStamp', () => {
  // Rendering the front page fans out to eight endpoints that each need the
  // poll stamp. Sharing one in-flight read collapses eight identical D1
  // queries into one — and must not turn into a cache while doing it.

  it('collapses concurrent callers onto one read', async () => {
    let reads = 0
    let release: (() => void) | undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const read = async () => {
      reads += 1
      await gate
      return 't1'
    }

    const all = Promise.all(Array.from({ length: 8 }, () => sharedTerminalStamp(read)))
    release!()

    expect(await all).toEqual(Array.from({ length: 8 }, () => 't1'))
    expect(reads).toBe(1)
  })

  it('reads again once the previous read has settled, so it is not a cache', async () => {
    // The whole point: no TTL, no retained value, therefore no window in which
    // a stale stamp can be served. A caller that arrives after the last read
    // finished sees whatever D1 says now.
    const stamps = ['t1', 't2']
    let reads = 0
    const read = async () => stamps[reads++]!

    expect(await sharedTerminalStamp(read)).toBe('t1')
    expect(await sharedTerminalStamp(read)).toBe('t2')
    expect(reads).toBe(2)
  })

  it('shares a rejection, and still retries on the next call', async () => {
    // Eight fan-out calls should report one database outage, not eight. And a
    // failed read must not poison the slot — the next request tries again.
    let reads = 0
    const failing = async () => {
      reads += 1
      throw new Error('D1 unavailable')
    }

    const both = await Promise.allSettled([
      sharedTerminalStamp(failing),
      sharedTerminalStamp(failing),
    ])
    expect(both.map((r) => r.status)).toEqual(['rejected', 'rejected'])
    expect(reads).toBe(1)

    expect(await sharedTerminalStamp(async () => 't3')).toBe('t3')
  })

  it('reads for itself when the shared read belongs to a request that has ended', async () => {
    // Workers rejects a joiner awaiting a cancelled request's promise rather
    // than leaving it pending. That is the owner's failure, not the database's,
    // so it must not become this caller's 503.
    let reads = 0
    const dead = async (): Promise<string> => {
      throw new Error(
        'This promise was created by a request that has since ended, so it can never settle.',
      )
    }
    const own = async () => {
      reads += 1
      return 'own'
    }

    const [owner, joiner] = await Promise.allSettled([
      sharedTerminalStamp(dead),
      sharedTerminalStamp(own),
    ])
    expect(owner.status).toBe('rejected')
    expect(joiner).toEqual({ status: 'fulfilled', value: 'own' })
    expect(reads).toBe(1)
  })

  it('does not hang on a read that never settles: waiters time out and read for themselves', async () => {
    // A read owned by a cancelled request never settles in Workers. A caller
    // that joined it must still get a stamp, and the dead slot must not trap
    // the callers that come after it.
    let clock = 0
    const now = () => clock
    const never = () => new Promise<string | null>(() => {})
    void sharedTerminalStamp(never, 20, now)

    expect(await sharedTerminalStamp(async () => 'own', 20, now)).toBe('own')

    clock = 50
    let reads = 0
    const fresh = async () => {
      reads += 1
      return 'fresh'
    }
    expect(await sharedTerminalStamp(fresh, 20, now)).toBe('fresh')
    expect(reads).toBe(1)
  })
})

describe('sharedVariantStamp', () => {
  // Every lab page calls the same routes with a different ?lab=, so each route's
  // own stamp read is shared under its payload name, the same way.

  it('collapses concurrent reads of one route, and keeps routes apart', async () => {
    let reads = 0
    let release: (() => void) | undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const read = (value: string) => async () => {
      reads += 1
      await gate
      return value
    }

    const all = Promise.all([
      ...Array.from({ length: 9 }, () => sharedVariantStamp('probes', read('p1'))),
      sharedVariantStamp('pay', read('y1')),
    ])
    release!()

    expect(await all).toEqual([...Array.from({ length: 9 }, () => 'p1'), 'y1'])
    expect(reads).toBe(2)
  })

  it('does not share with the poll stamp, and reads again once settled', async () => {
    let reads = 0
    const read = async () => `v${++reads}`

    const [variant, stamp] = await Promise.all([
      sharedVariantStamp('terminal', read),
      sharedTerminalStamp(async () => 'tick'),
    ])
    expect([variant, stamp]).toEqual(['v1', 'tick'])
    expect(await sharedVariantStamp('terminal', read)).toBe('v2')
  })
})
