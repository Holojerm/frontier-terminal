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
 * How long an isolate, and the compute gate for all of them, leaves D1 alone once it has
 * said it is overloaded. Asking again inside its ten-second window adds to what it is
 * refusing, so nothing is retried: a route answers with its last good payload
 * (terminal-cache.ts › freshOrLastGood) and D1 gets the time to recover. Half the window,
 * because the compute gate lets only a few reads back in at the end of it.
 */
export const D1_PAUSE_MS = 5_000

let pausedUntil = 0

/** Whether this isolate is leaving D1 alone after an overload. */
export function isD1Paused(now: number = Date.now()): boolean {
  return now < pausedUntil
}

/** Starts the pause if `error` is D1 saying it is overloaded. */
export function pauseOnOverload(error: unknown, now: number = Date.now()): void {
  if (isD1Overload(error)) pausedUntil = now + D1_PAUSE_MS
}

/** Test-only. */
export function resumeD1ForTest(): void {
  pausedUntil = 0
}

/** A read this app declined to send, to protect D1. Its message makes it a D1 fault like D1's own. */
export class D1Refused extends Error {
  constructor(why: string) {
    super(`D1_NOT_ASKED: ${why}`)
  }
}

/**
 * `query` (a read) with a D1 fault in it thrown as a 503, and not sent at all while D1 is
 * being left alone.
 */
export function withDatabaseFault<A extends unknown[], T>(
  query: (...args: A) => Promise<T>,
): (...args: A) => Promise<T> {
  return async (...args) => {
    try {
      if (isD1Paused()) throw new D1Refused('reads are paused after an overload')
      return await query(...args)
    } catch (error) {
      pauseOnOverload(error)
      throw asDatabaseFault(error)
    }
  }
}
