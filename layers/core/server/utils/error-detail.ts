// The part of a 5xx log line that has to say something a reader can act on; pathForLog
// (server/utils/log.ts) is the other half, keeping the query string out.

/**
 * An error's message with its `cause` folded in.
 * layers/core/server/utils/terminal-handler.ts rethrows every D1 fault as one
 * `503 Database unavailable` with the real error as `cause`, so a digest of the
 * wrapper alone says nothing actionable. The first cause whose message says
 * something new (deeper is a stack trace, already on the log line), except a
 * failed Drizzle query (queryDetail).
 */
export function errorDetail(error: unknown): string {
  const message = messageOf(error)
  const causes = causeChain(error)
  // Causes first: Nitro wraps a thrown query error in an HTTPError with the
  // same message, so the query error is further down.
  const query = [...causes, error].find((e) => messageOf(e).startsWith(FAILED_QUERY))
  if (query !== undefined) return queryDetail(message, query)
  const inner = causes.map(messageOf).find((m) => m && m !== message)
  return inner ? `${message}: ${inner}` : message
}

/**
 * Up to three causes down. h3 v2's HTTPError keeps its whole input as `cause`,
 * so `createError({ …, cause })` puts the error it was given two levels down.
 */
function causeChain(error: unknown): unknown[] {
  const chain: unknown[] = []
  for (
    let c = causeOf(error);
    c != null && chain.length < 3 && !chain.includes(c);
    c = causeOf(c)
  ) {
    chain.push(c)
  }
  return chain
}

const FAILED_QUERY = 'Failed query: '

/**
 * Drizzle's DrizzleQueryError message is the whole statement, one `?` per
 * bound id, then every parameter, and the spool keeps 500 characters
 * (server/utils/ops.ts › recordOpsEvent). So the D1 error it wraps, the only
 * part that says why, was always cut off (#182). The reason goes first, and
 * the statement follows with each `?` run folded to a count.
 */
function queryDetail(message: string, query: unknown): string {
  const statement = messageOf(query)
    .slice(FAILED_QUERY.length)
    .split('\nparams:')[0]!
    .replace(/\?(?:, \?)+/g, (run) => `?×${run.split(',').length}`)
  const reason = causeOf(query)
  const head = [
    message.startsWith(FAILED_QUERY) ? null : message,
    reason == null ? 'query failed' : messageOf(reason),
  ]
  return `${head.filter(Boolean).join(': ')} (in: ${statement})`
}

function messageOf(error: unknown): string {
  return (error as { message?: string } | null)?.message ?? String(error)
}

function causeOf(error: unknown): unknown {
  return (error as { cause?: unknown } | null)?.cause
}
