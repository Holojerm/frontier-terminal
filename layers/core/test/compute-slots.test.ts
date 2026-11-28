// A cold lab render's ~19 computes reach D1 a few at a time (2026-11-24, 2026-11-28).

import { describe, expect, it } from 'vitest'

function fakeClock() {
  let t = 0
  return {
    now: () => t,
    sleep: async (ms: number) => {
      t += ms
      // A macrotask, as a real timer is, so the test's own setTimeouts interleave.
      await new Promise((r) => setTimeout(r, 0))
    },
    advance: (ms: number) => {
      t += ms
    },
  }
}

function gate() {
  let open!: () => void
  const opened = new Promise<void>((resolve) => (open = resolve))
  return { opened, open }
}

describe('withComputeSlot', () => {
  it('runs at most COMPUTE_SLOTS computes at once and the rest as slots free', async () => {
    const clock = fakeClock()
    let running = 0
    let peak = 0
    const gates = Array.from({ length: COMPUTE_SLOTS + 3 }, gate)
    const all = Promise.all(
      gates.map((g, i) =>
        withComputeSlot(async () => {
          running++
          peak = Math.max(peak, running)
          await g.opened
          running--
          return i
        }, clock),
      ),
    )
    for (const g of gates) {
      await new Promise((r) => setTimeout(r, 0))
      g.open()
    }
    expect(await all).toEqual(gates.map((_, i) => i))
    expect(peak).toBe(COMPUTE_SLOTS)
  })

  it('frees the slot when a compute throws', async () => {
    const clock = fakeClock()
    await expect(
      withComputeSlot(async () => {
        throw new Error('boom')
      }, clock),
    ).rejects.toThrow('boom')
    const peaks = await Promise.all(
      Array.from({ length: COMPUTE_SLOTS }, () => withComputeSlot(async () => 'ran', clock)),
    )
    expect(peaks).toHaveLength(COMPUTE_SLOTS)
    expect(clock.now()).toBe(0)
  })

  it('reclaims slots whose owners never finished, and never waits past COMPUTE_SLOT_WAIT_MS', async () => {
    const clock = fakeClock()
    // Requests cancelled mid-compute: their `finally` never runs.
    for (let i = 0; i < COMPUTE_SLOTS; i++) void withComputeSlot(() => new Promise(() => {}), clock)
    await new Promise((r) => setTimeout(r, 0))

    expect(await withComputeSlot(async () => 'ran', clock)).toBe('ran')
    expect(clock.now()).toBeGreaterThanOrEqual(COMPUTE_SLOT_WAIT_MS)
    expect(clock.now()).toBeLessThan(COMPUTE_SLOT_WAIT_MS + 100)

    clock.advance(COMPUTE_SLOT_LEASE_MS)
    const before = clock.now()
    expect(await withComputeSlot(async () => 'free', clock)).toBe('free')
    expect(clock.now()).toBe(before)
  })
})
