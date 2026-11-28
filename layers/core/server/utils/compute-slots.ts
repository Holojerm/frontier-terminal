// A per-isolate cap on payload computes running at once.
//
// A cold lab page calls about 19 API routes in one render, and each cache miss
// runs several D1 reads, some over whole tables. D1 runs one query at a time per
// database, so firing them together only lengthens its queue: on 2026-11-24 and
// 2026-11-28 one scraper's two or three cold lab renders drove it to "overloaded"
// and failed every query in flight. Capped, the same work reaches D1 at a rate it
// takes, at little cost in total time.
//
// Waiters poll on their own timer rather than being woken by the request that
// frees a slot. A promise resolved from another request's context is dropped if
// that request ends first (see terminal-cache.ts › STAMP_SHARE_WAIT_MS), and a
// cancelled request never runs its `finally`, so its slot is reclaimed after
// COMPUTE_SLOT_LEASE_MS. Past COMPUTE_SLOT_WAIT_MS a waiter runs anyway: the cap
// shapes load, it never fails a request.

export const COMPUTE_SLOTS = 6

/** A slot held longer than this belongs to a request that was cancelled mid-compute. */
export const COMPUTE_SLOT_LEASE_MS = 10_000

/** The longest a compute waits for a slot before it runs regardless. */
export const COMPUTE_SLOT_WAIT_MS = 5_000

const POLL_MS = 20

interface Slot {
  startedAt: number
}

const held = new Set<Slot>()

export interface SlotClock {
  now: () => number
  sleep: (ms: number) => Promise<void>
}

const realClock: SlotClock = {
  now: Date.now,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}

/** `run`, once fewer than COMPUTE_SLOTS computes are running in this isolate. */
export async function withComputeSlot<T>(
  run: () => Promise<T>,
  clock: SlotClock = realClock,
): Promise<T> {
  const giveUpAt = clock.now() + COMPUTE_SLOT_WAIT_MS
  for (;;) {
    const now = clock.now()
    for (const slot of held) if (now - slot.startedAt > COMPUTE_SLOT_LEASE_MS) held.delete(slot)
    if (held.size < COMPUTE_SLOTS || now >= giveUpAt) break
    await clock.sleep(POLL_MS)
  }
  const slot: Slot = { startedAt: clock.now() }
  held.add(slot)
  try {
    return await run()
  } finally {
    held.delete(slot)
  }
}
