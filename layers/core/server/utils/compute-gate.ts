// The one place that decides how many payload computes D1 is doing.
//
// D1 runs one query at a time per database and turns work away once a burst has used
// too much of it in ten seconds. A cap per isolate does not bound that: a burst opens
// many isolates, each with its own cap, and each recomputes the same payload because KV
// takes up to a minute to show one data center what another wrote (#744). So the cap, and
// the record of what is being computed, live in one Durable Object that every isolate
// asks (compute-gate-client.ts, routes/_compute/).
//
// It grants a compute only while fewer than `slots` are running, never two for one key,
// and keeps each result long enough to hand it to everyone who asked for the same key. A
// caller that waits too long is refused, not let through: it serves the route's last good
// payload. After D1 says it is overloaded it refuses everything for D1_PAUSE_MS.
//
// Waiters poll on their own timer rather than being woken by the request that frees a
// slot: the same class runs inside a Worker isolate when the object is unreachable, and
// there a promise resolved from another request's context is dropped if that request
// ends first. A holder that never releases (a cancelled request) loses its lease.
//
// The pages an /export file is read in are counted here too, in slots of their own, so a
// crawl of the exports waits on itself and not in front of readers' payloads.

/** Payload computes D1 does at once, for every reader together. */
export const COMPUTE_SLOTS = 6

/** How many may be running for one nobody is waiting on to start (terminal-cache.ts › StandIn). */
export const BACKGROUND_SLOTS = 2

/** Pages of /export files D1 reads at once, for every caller together. On top of COMPUTE_SLOTS, not out of them. */
export const EXPORT_SLOTS = 2

/** A compute holding its slot longer than this belongs to a request that was cancelled. */
export const COMPUTE_LEASE_MS = 15_000

/** How long a reader's request waits for its payload before it gets the last good one. */
export const COMPUTE_WAIT_MS = 8_000

/** The same for a compute behind a response, whose waitUntil ends 30 seconds after it. */
export const BACKGROUND_WAIT_MS = 10_000

/** How long a result is handed out from here. Past KV's 60-second memory of a missing key, so every data center can read it there by then. */
export const RESULT_KEEP_MS = 90_000

/** The most the kept results may hold: an object has 128 MB, and a payload is 5 KB to 2 MB. */
export const RESULTS_MAX_CHARS = 24_000_000

const POLL_MS = 25

export interface GateClock {
  now: () => number
  sleep: (ms: number) => Promise<void>
}

const realClock: GateClock = {
  now: Date.now,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}

export type Refusal = 'busy' | 'computing' | 'paused'

export type Grant =
  /** Compute it, then release the lease with the result. */
  | { lease: string }
  /** Somebody else just did: the payload, as JSON. */
  | { result: string }
  /** No slot in time, this key's own compute still running, or D1 being left alone after an overload. */
  | { refused: Refusal }

/** An export page has no key and no result to share: a slot, or none. */
export type ExportGrant = { lease: string } | { refused: Exclude<Refusal, 'computing'> }

export interface Release {
  /** The payload as JSON, or undefined when the compute failed. */
  result?: string
  /** D1 said it was overloaded. */
  overloaded?: boolean
}

export interface Gate {
  acquire(key: string, background: boolean): Promise<Grant>
  /** A slot to read one page of an export in. */
  acquireExport(): Promise<ExportGrant>
  release(lease: string, outcome: Release): Promise<void>
}

export interface GateLimits {
  slots: number
  background: number
  exports?: number
}

export class ComputeGate implements Gate {
  private readonly running = new Map<string, { lease: string; startedAt: number }>()
  /** When each export page's read began, by lease. */
  private readonly exporting = new Map<string, number>()
  private readonly results = new Map<string, { result: string; at: number }>()
  private resultChars = 0
  private pausedUntil = 0
  private leases = 0

  constructor(
    private readonly limits: GateLimits = { slots: COMPUTE_SLOTS, background: BACKGROUND_SLOTS },
    private readonly clock: GateClock = realClock,
  ) {}

  async acquire(key: string, background: boolean): Promise<Grant> {
    const giveUpAt = this.clock.now() + (background ? BACKGROUND_WAIT_MS : COMPUTE_WAIT_MS)
    const limit = background ? this.limits.background : this.limits.slots
    for (;;) {
      const now = this.clock.now()
      this.sweep(now)
      const done = this.results.get(key)
      if (done) return { result: done.result }
      if (now < this.pausedUntil) return { refused: 'paused' }
      // Taken in the same turn as the check, so two waiters never share the last slot.
      if (!this.running.has(key) && this.running.size < limit) {
        const lease = String(++this.leases)
        this.running.set(key, { lease, startedAt: now })
        return { lease }
      }
      if (now >= giveUpAt) return { refused: this.running.has(key) ? 'computing' : 'busy' }
      await this.clock.sleep(POLL_MS)
    }
  }

  async acquireExport(): Promise<ExportGrant> {
    const giveUpAt = this.clock.now() + COMPUTE_WAIT_MS
    for (;;) {
      const now = this.clock.now()
      this.sweep(now)
      if (now < this.pausedUntil) return { refused: 'paused' }
      if (this.exporting.size < (this.limits.exports ?? EXPORT_SLOTS)) {
        const lease = String(++this.leases)
        this.exporting.set(lease, now)
        return { lease }
      }
      if (now >= giveUpAt) return { refused: 'busy' }
      await this.clock.sleep(POLL_MS)
    }
  }

  async release(lease: string, { result, overloaded }: Release): Promise<void> {
    const now = this.clock.now()
    if (overloaded) this.pausedUntil = now + D1_PAUSE_MS
    this.exporting.delete(lease)
    for (const [key, held] of this.running) {
      if (held.lease !== lease) continue
      this.running.delete(key)
      if (result !== undefined) this.keep(key, result, now)
    }
  }

  private keep(key: string, result: string, at: number): void {
    if (result.length > RESULTS_MAX_CHARS / 4) return
    this.drop(key)
    this.results.set(key, { result, at })
    this.resultChars += result.length
    // A Map keeps insertion order, so the first is the oldest.
    for (const oldest of this.results.keys()) {
      if (this.resultChars <= RESULTS_MAX_CHARS) break
      this.drop(oldest)
    }
  }

  private drop(key: string): void {
    this.resultChars -= this.results.get(key)?.result.length ?? 0
    this.results.delete(key)
  }

  private sweep(now: number): void {
    for (const [key, held] of this.running) {
      if (now - held.startedAt > COMPUTE_LEASE_MS) this.running.delete(key)
    }
    for (const [lease, startedAt] of this.exporting) {
      if (now - startedAt > COMPUTE_LEASE_MS) this.exporting.delete(lease)
    }
    for (const [key, { at }] of this.results) {
      if (now - at <= RESULT_KEEP_MS) break
      this.drop(key)
    }
  }
}
