// The one cap on the payload computes D1 does for every isolate together, and the record
// that keeps two of them from computing the same payload (#744).

import { afterEach, describe, expect, it } from 'vitest'

/** A clock that only moves when something waits on it. */
function fakeClock() {
  let t = 0
  return {
    now: () => t,
    sleep: async (ms: number) => {
      t += ms
      // A macrotask, as a real timer is, so the test's own code interleaves.
      await new Promise((r) => setTimeout(r, 0))
    },
    advance: (ms: number) => void (t += ms),
  }
}

const gateAt = (clock: ReturnType<typeof fakeClock>, slots = 6, background = 2) =>
  new ComputeGate({ slots, background }, clock)

const leaseOf = (grant: Grant): string => {
  if (!('lease' in grant)) throw new Error(`expected a lease, got ${JSON.stringify(grant)}`)
  return grant.lease
}

afterEach(resumeD1ForTest)

describe('ComputeGate', () => {
  it('runs one compute per key, and hands its result to everyone who asked', async () => {
    const gate = gateAt(fakeClock())
    const lease = leaseOf(await gate.acquire('prices', false))
    const waiting = Array.from({ length: 20 }, () => gate.acquire('prices', false))
    await gate.release(lease, { result: '{"rows":1}' })
    expect(await Promise.all(waiting)).toEqual(
      Array.from({ length: 20 }, () => ({ result: '{"rows":1}' })),
    )
  })

  it('refuses a caller that waited too long rather than letting it through', async () => {
    const clock = fakeClock()
    const gate = gateAt(clock, 2)
    await gate.acquire('a', false)
    await gate.acquire('b', false)
    // Held past the wait but not past the lease.
    expect(await gate.acquire('c', false)).toEqual({ refused: 'busy' })
    expect(clock.now()).toBeGreaterThanOrEqual(COMPUTE_WAIT_MS)
    expect(clock.now()).toBeLessThan(COMPUTE_LEASE_MS)
  })

  it('says when a caller gave up on its own key rather than on a slot', async () => {
    const gate = gateAt(fakeClock())
    await gate.acquire('slow', false)
    expect(await gate.acquire('slow', false)).toEqual({ refused: 'computing' })
  })

  it('starts a background compute only while few are running', async () => {
    const gate = gateAt(fakeClock(), 6, 2)
    const first = leaseOf(await gate.acquire('a', false))
    await gate.acquire('b', false)
    expect(await gate.acquire('c', true)).toEqual({ refused: 'busy' })
    await gate.release(first, {})
    leaseOf(await gate.acquire('c', true))
  })

  it('lets the next caller compute when one fails, and takes back the lease of one that vanished', async () => {
    const clock = fakeClock()
    const gate = gateAt(clock, 1)
    await gate.release(leaseOf(await gate.acquire('a', false)), {})
    leaseOf(await gate.acquire('a', false))
    clock.advance(COMPUTE_LEASE_MS + 1)
    leaseOf(await gate.acquire('a', false))
  })

  it('refuses everything for D1_PAUSE_MS after an overload, except a result it already has', async () => {
    const clock = fakeClock()
    const gate = gateAt(clock)
    await gate.release(leaseOf(await gate.acquire('done', false)), { result: '1' })
    await gate.release(leaseOf(await gate.acquire('a', false)), { overloaded: true })
    expect(await gate.acquire('b', false)).toEqual({ refused: 'paused' })
    expect(await gate.acquire('done', false)).toEqual({ result: '1' })
    clock.advance(D1_PAUSE_MS)
    leaseOf(await gate.acquire('b', false))
  })

  it('forgets a result after RESULT_KEEP_MS, and the oldest first when they are too large', async () => {
    const clock = fakeClock()
    const gate = gateAt(clock)
    const store = async (key: string, chars: number) =>
      gate.release(leaseOf(await gate.acquire(key, false)), { result: 'x'.repeat(chars) })
    for (const key of ['a', 'b', 'c', 'd', 'e']) await store(key, RESULTS_MAX_CHARS / 4)
    leaseOf(await gate.acquire('a', false))
    expect(await gate.acquire('b', false)).toHaveProperty('result')
    clock.advance(RESULT_KEEP_MS + 1)
    leaseOf(await gate.acquire('b', false))
  })
})

describe('gatedCompute', () => {
  /** The gate over its wire format, as the Durable Object's routes answer it. */
  function wired(gate: ComputeGate): Gate {
    return remoteGate({
      idFromName: (name) => name,
      get: () => ({
        fetch: async (request) => {
          const url = new URL(request.url)
          if (url.pathname.endsWith('/release')) {
            await gate.release(url.searchParams.get('lease')!, {
              result: (await request.text()) || undefined,
              overloaded: url.searchParams.get('overloaded') === '1',
            })
            return new Response(null, { status: 204 })
          }
          return grantResponse(
            await gate.acquire(
              url.searchParams.get('key')!,
              url.searchParams.get('background') === '1',
            ),
          )
        },
      }),
    })
  }

  it('never lets isolates together run more than COMPUTE_SLOTS, or one key twice', async () => {
    const shared = new ComputeGate()
    let running = 0
    let peak = 0
    const computed: string[] = []
    // Eight isolates, each wanting the same thirty payloads at once.
    const answers = await Promise.all(
      Array.from({ length: 8 * 30 }, async (_, i) => {
        const key = `payload-${i % 30}`
        const answer = await gatedCompute(
          key,
          async () => {
            peak = Math.max(peak, ++running)
            await new Promise((r) => setTimeout(r, 5))
            running--
            computed.push(key)
            return { key }
          },
          {},
          wired(shared),
        )
        return answer instanceof ComputedElsewhere ? answer.value : answer
      }),
    )
    expect(answers.map((a) => a.key)).toEqual(answers.map((_, i) => `payload-${i % 30}`))
    expect(computed.toSorted()).toEqual([...new Set(computed)].toSorted())
    expect(computed).toHaveLength(30)
    expect(peak).toBeLessThanOrEqual(COMPUTE_SLOTS)
  })

  it('turns a refusal into a D1 fault for a reader and a skip behind a response', async () => {
    const paused = new ComputeGate()
    const lease = leaseOf(await paused.acquire('x', false))
    await paused.release(lease, { overloaded: true })
    const never = async () => {
      throw new Error('reached D1')
    }
    const read = withDatabaseFault(() => gatedCompute('y', never, {}, wired(paused)))
    expect(isDatabaseFault(await read().catch((e: unknown) => e))).toBe(true)
    await expect(
      gatedCompute('y', never, { background: true }, wired(paused)),
    ).rejects.toMatchObject({ skipped: true })
  })

  it('tells every isolate to leave D1 alone when one compute finds it overloaded', async () => {
    const shared = new ComputeGate()
    await expect(
      gatedCompute(
        'a',
        async () => {
          throw new Error('D1_ERROR: D1 DB is overloaded. Requests queued for too long.')
        },
        {},
        wired(shared),
      ),
    ).rejects.toThrow('overloaded')
    expect(await shared.acquire('b', false)).toEqual({ refused: 'paused' })
  })

  it('computes under a gate of its own when the shared one is unreachable', async () => {
    const broken: Gate = {
      acquire: async () => {
        throw new Error('Durable Object reset')
      },
      release: async () => {},
    }
    expect(await gatedCompute('z', async () => 'value', {}, broken)).toBe('value')
  })

  it('holds the request open until its slot is released, so an answered page never leaks one', async () => {
    const shared = new ComputeGate()
    const deferred: Promise<unknown>[] = []
    let finish = () => {}
    const computing = gatedCompute(
      'loser',
      () => new Promise<string>((resolve) => (finish = () => resolve('late'))),
      { defer: (p) => deferred.push(p) },
      wired(shared),
    )
    // The page answered from KV while this ran. What Workers was asked to wait for by then
    // is all that finishes, and it must include the release.
    expect(deferred).toHaveLength(1)
    await new Promise((r) => setTimeout(r, 0))
    finish()
    await Promise.all(deferred)
    expect(await shared.acquire('loser', false)).toEqual({ result: '"late"' })
    expect(await computing).toBe('late')
  })

  it('gives its slot straight back when the answer was found while it waited for one', async () => {
    const shared = new ComputeGate({ slots: 1, background: 1 })
    const held = leaseOf(await shared.acquire('other', false))
    let answered = false
    let ran = false
    const waiting = gatedCompute(
      'loser',
      async () => (ran = true),
      { unneeded: () => answered },
      wired(shared),
    )
    answered = true
    await shared.release(held, {})
    await expect(waiting).rejects.toMatchObject({ skipped: true })
    expect(ran).toBe(false)
    leaseOf(await shared.acquire('next', false))
  })
})
