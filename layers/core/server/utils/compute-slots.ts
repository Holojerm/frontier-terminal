// A per-isolate cap on payload computes running at once.
//
// A cold lab page calls about 19 API routes in one render, and each cache miss
// runs several D1 reads, some over whole tables. D1 runs one query at a time per
// database, so firing them together only lengthens its queue: one scraper's two
// or three cold lab renders drove it to "overloaded" and failed every query in
// flight. Capped, the same work reaches D1 at a rate it takes, at little cost in
// total time.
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

/**
 * Takes a slot once fewer than `limit` are held. After `waitMs` a reader's
 * compute takes one anyway and a background compute gets none (null). The slot
 * is added in the same turn as the check, so two waiters never share the last one.
 */
async function takeSlot(
  limit: number,
  waitMs: number,
  pastWait: 'run' | 'skip',
  clock: SlotClock,
): Promise<Slot | null> {
  const giveUpAt = clock.now() + waitMs
  for (;;) {
    const now = clock.now()
    for (const slot of held) if (now - slot.startedAt > COMPUTE_SLOT_LEASE_MS) held.delete(slot)
    const late = now >= giveUpAt
    if (held.size < limit || (late && pastWait === 'run')) {
      const slot: Slot = { startedAt: now }
      held.add(slot)
      return slot
    }
    if (late) return null
    await clock.sleep(POLL_MS)
  }
}

async function holding<T>(slot: Slot, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } finally {
    held.delete(slot)
  }
}

/** `run`, once fewer than COMPUTE_SLOTS computes are running in this isolate. */
export async function withComputeSlot<T>(
  run: () => Promise<T>,
  clock: SlotClock = realClock,
): Promise<T> {
  const slot = await takeSlot(COMPUTE_SLOTS, COMPUTE_SLOT_WAIT_MS, 'run', clock)
  return holding(slot!, run)
}

/**
 * How many computes may run at once when nobody is waiting on them: a payload
 * recomputed behind a response that its previous one already answered
 * (terminal-cache.ts › StandIn). Fewer than a reader's, since the point of
 * answering first is that D1 sees the recomputes at a rate it takes.
 */
export const BACKGROUND_SLOTS = 2

/** A request's waitUntil ends 30 seconds after its response, so a compute that cannot start by now would not finish. */
export const BACKGROUND_SLOT_WAIT_MS = 15_000

/** Thrown when a background compute found no slot in time. `skipped` tells the cache it is not a failure. */
export class SlotUnavailable extends Error {
  readonly skipped = true
  constructor() {
    super('No compute slot came free')
  }
}

/** `run`, once fewer than BACKGROUND_SLOTS computes of any kind are running, or not at all (SlotUnavailable). */
export async function withBackgroundSlot<T>(
  run: () => Promise<T>,
  clock: SlotClock = realClock,
): Promise<T> {
  const slot = await takeSlot(BACKGROUND_SLOTS, BACKGROUND_SLOT_WAIT_MS, 'skip', clock)
  if (!slot) throw new SlotUnavailable()
  return holding(slot, run)
}
