// A D1 failure inside a route's query is a 503 like one in the stamp read
// (terminal-handler.ts › liveStamp), not a bare 500, which the status and the
// digest would call a bug in our code.

const D1_FAULT = /^Failed query: |D1_|SQLITE_|Network connection lost|storage (?:operation|caused)/i

function messages(error: unknown): string[] {
  const out: string[] = []
  for (let e = error, depth = 0; e != null && depth < 3; depth++) {
    out.push((e as { message?: string }).message ?? String(e))
    e = (e as { cause?: unknown }).cause
  }
  return out
}

/** Whether `error` is the database failing, as opposed to our code or a deliberate HTTP error. */
export function isD1Fault(error: unknown): boolean {
  if (typeof (error as { statusCode?: unknown } | null)?.statusCode === 'number') return false
  return messages(error).some((m) => D1_FAULT.test(m))
}

/** Rethrows a D1 fault as a 503 carrying the original as `cause`; anything else unchanged. */
export function asDatabaseFault(error: unknown): unknown {
  return isD1Fault(error)
    ? createError({ statusCode: 503, message: 'Database unavailable', cause: error })
    : error
}

/** Whether `error` is the 503 that asDatabaseFault and the stamp read throw for a D1 fault. */
export function isDatabaseFault(error: unknown): boolean {
  if ((error as { statusCode?: unknown } | null)?.statusCode !== 503) return false
  // h3 v2's HTTPError keeps its whole input as `cause`, so the fault it was
  // given is two levels down.
  let cause = (error as { cause?: unknown }).cause
  for (let depth = 0; cause != null && depth < 3; depth++) {
    if (isD1Fault(cause)) return true
    cause = (cause as { cause?: unknown }).cause
  }
  return false
}

const OVERLOADED = /D1 DB is overloaded/i

/** D1 turning work away ("Requests queued for too long", "Too many resources consumed within a 10 second window"), which passes in seconds. */
export function isD1Overload(error: unknown): boolean {
  return isD1Fault(error) && messages(error).some((m) => OVERLOADED.test(m))
}

/**
 * How long a read waits before its one retry after an overload, jittered so
 * the reads that failed together don't all return at the same instant.
 *
 * Long enough for "Requests queued for too long" to pass. Not for "Too many
 * resources consumed within a 10 second window": that clears only once the
 * window has rolled past the burst, so this retry often fails too. It stays
 * short on purpose. A wait that outlasts the window would hold a page's 19
 * requests for most of ten seconds, on a render that took ten on 2026-12-09,
 * and a second try inside the window adds reads to the overload. A route that
 * still fails answers with its last good payload
 * (terminal-cache.ts › freshOrLastGood).
 */
export const OVERLOAD_RETRY_MS = { min: 500, max: 1500 } as const

/** `read`, run again once after a jittered wait if D1 says it is overloaded. Only for reads: a write may have landed. */
export async function retryOnOverload<T>(
  read: () => Promise<T>,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<T> {
  try {
    return await read()
  } catch (error) {
    if (!isD1Overload(error)) throw error
    const { min, max } = OVERLOAD_RETRY_MS
    await wait(min + Math.random() * (max - min))
    return await read()
  }
}

/** `query` (a read), retried once after a D1 overload, with a D1 fault in it thrown as a 503. */
export function withDatabaseFault<A extends unknown[], T>(
  query: (...args: A) => Promise<T>,
): (...args: A) => Promise<T> {
  return async (...args) => {
    try {
      return await retryOnOverload(() => query(...args))
    } catch (error) {
      throw asDatabaseFault(error)
    }
  }
}
