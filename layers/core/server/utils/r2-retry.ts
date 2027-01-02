// One retry for R2's transient internal error. R2 answers the odd put or get
// with "We encountered an internal error. Please try again. (10001)"; every
// source that hit it recovered on its next tick (#1062), so a single short
// retry saves the tick. Any other error is the caller's to handle.

/** The wait before the one retry. */
export const R2_RETRY_DELAY_MS = 300

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** True for R2's error 10001, the one its own message says to try again. */
export function isR2InternalError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err)
  return /\(10001\)/.test(message)
}

/** `op`, run again once after R2_RETRY_DELAY_MS if it failed with error 10001. */
export async function withR2Retry<T>(
  op: () => Promise<T>,
  sleep: (ms: number) => Promise<void> = defaultSleep,
): Promise<T> {
  try {
    return await op()
  } catch (err) {
    if (!isR2InternalError(err)) throw err
    await sleep(R2_RETRY_DELAY_MS)
    return await op()
  }
}

/**
 * Workers opens six connections at once and queues the rest. An R2 put takes about 400 ms from
 * production, so 64 files one after another took 26 s (2027-01-02).
 */
const AT_ONCE = 6

/** `run` on every item, six at a time. */
export async function eachOf<T>(
  items: readonly T[],
  run: (item: T) => Promise<unknown>,
): Promise<void> {
  for (let i = 0; i < items.length; i += AT_ONCE) {
    await Promise.all(items.slice(i, i + AT_ONCE).map(run))
  }
}
