// Asks the compute gate (compute-gate.ts) before a payload is computed from D1.
//
// The gate is one Durable Object for the whole site. Its requests are answered by
// routes/_compute/*, which exist only inside it. When it cannot be reached, or there is
// no binding (`nuxt dev`), the isolate falls back to a smaller gate of its own, so the
// work stays capped either way.

/** The object's name. Never reused after a move: a location hint applies only when an object is created. */
const GATE_OBJECT = 'compute-gate-1'
const GATE_BINDING = 'COMPUTE_GATE'
const GATE_PATH = '/_compute'
/** Which kind of Grant an answer is; the body is the lease or the payload. */
const GRANT_HEADER = 'x-compute-grant'

/** `grant` as the gate's routes answer it. */
export function grantResponse(grant: Grant | ExportGrant): Response {
  const [kind, body] =
    'lease' in grant
      ? ['lease', grant.lease]
      : 'result' in grant
        ? ['result', grant.result]
        : [grant.refused, '']
  return new Response(body, { headers: { [GRANT_HEADER]: kind } })
}

interface GateNamespace {
  idFromName(name: string): unknown
  get(id: never, options: { locationHint: string }): { fetch(request: Request): Promise<Response> }
}

/** A gate in another object, over its fetch handler. */
export function remoteGate(namespace: GateNamespace): Gate {
  const call = async (path: string, params: Record<string, string>, body?: string) => {
    // Beside D1's primary, which every compute then reads.
    const stub = namespace.get(namespace.idFromName(GATE_OBJECT) as never, { locationHint: 'enam' })
    const url = `https://compute-gate.internal${GATE_PATH}${path}?${new URLSearchParams(params)}`
    const response = await stub.fetch(new Request(url, { method: 'POST', body }))
    if (!response.ok) throw new Error(`compute gate answered ${response.status}`)
    return response
  }
  return {
    async acquire(key, background) {
      const response = await call('/acquire', { key, background: background ? '1' : '0' })
      const text = await response.text()
      const kind = response.headers.get(GRANT_HEADER)
      if (kind === 'lease') return { lease: text }
      if (kind === 'result') return { result: text }
      return { refused: kind === 'paused' || kind === 'computing' ? kind : 'busy' }
    },
    async acquireExport() {
      const response = await call('/export', {})
      const lease = await response.text()
      const kind = response.headers.get(GRANT_HEADER)
      return kind === 'lease' ? { lease } : { refused: kind === 'paused' ? kind : 'busy' }
    },
    async release(lease, { result, overloaded }) {
      await call('/release', { lease, overloaded: overloaded ? '1' : '0' }, result)
    },
  }
}

/** The isolate's own gate, for when the shared one is out of reach. Half its slots, since other isolates may be on theirs. */
const ownGate = new ComputeGate({
  slots: COMPUTE_SLOTS / 2,
  background: 1,
  exports: EXPORT_SLOTS / 2,
})

function sharedGate(): Gate | undefined {
  const env = (globalThis as { __env__?: Record<string, unknown> }).__env__
  const namespace = env?.[GATE_BINDING] as GateNamespace | undefined
  return typeof namespace?.idFromName === 'function' ? remoteGate(namespace) : undefined
}

/** `ask`'s answer from the shared gate, or from this isolate's own when that one is out of reach, and the gate that gave it. */
async function askGate<G>(
  shared: Gate | undefined,
  ask: (gate: Gate) => Promise<G>,
): Promise<{ gate: Gate; grant: G }> {
  const gate = shared ?? ownGate
  try {
    return { gate, grant: await ask(gate) }
  } catch (error) {
    logEvent('warn', 'compute_gate_unreachable', { error: String(error) })
    return { gate: ownGate, grant: await ask(ownGate) }
  }
}

/** Gives `lease` back. Never rejects: an unreleased lease runs out by itself. */
function giveBack(gate: Gate, lease: string, outcome: Release): Promise<void> {
  return gate.release(lease, outcome).catch((error: unknown) => {
    logEvent('warn', 'compute_gate_unreachable', { error: String(error) })
  })
}

/** Thrown when a background compute got no slot in time. `skipped` tells the cache it is not a failure. */
export class SlotUnavailable extends Error {
  readonly skipped = true
  constructor() {
    super('No compute slot came free')
  }
}

/** Thrown when a compute's turn came after its payload was found elsewhere. `skipped` tells the cache it is not a failure. */
class ComputeUnneeded extends Error {
  readonly skipped = true
  constructor() {
    super('The payload was found before this compute began')
  }
}

/** Each refusal as the ops event words it: a slow query and a full gate have different fixes. */
const REFUSALS: Readonly<Record<Refusal, string>> = {
  busy: 'every compute slot was busy',
  computing: 'its compute was still running',
  paused: 'reads are paused after an overload',
}

/** A compute this long is logged: past COMPUTE_WAIT_MS everyone else who asks for its key is refused. */
export const SLOW_COMPUTE_MS = COMPUTE_WAIT_MS / 2

/** A payload another request computed, which it also stored. */
export class ComputedElsewhere<T> {
  constructor(readonly value: T) {}
}

export interface GatedOptions {
  /** Nobody is waiting on it: it runs only while few computes do, and is skipped otherwise. */
  background?: boolean
  /** The request's waitUntil, which holds the request open until its slot is released. */
  defer?: (promise: Promise<unknown>) => void
  /** Asked once a slot is free: true when the caller already has its answer, so the slot goes straight back. */
  unneeded?: () => boolean
}

/**
 * `run`'s value for `key`, from whichever request computes it. The only way a payload's
 * query may reach D1: a reader's compute that is refused throws D1Refused, which the
 * routes answer with their last good payload.
 *
 * All of it is handed to `defer`, not only the release. A page whose slow KV read beat its
 * compute answers and ends, and Workers drops what an ended request left running: the slot
 * then stayed taken for COMPUTE_LEASE_MS, and one such page held all six while every other
 * reader was refused (#1157).
 */
export function gatedCompute<T>(
  key: string,
  run: () => Promise<T>,
  options: GatedOptions = {},
  shared: Gate | undefined = sharedGate(),
): Promise<T | ComputedElsewhere<T>> {
  const computing = computeInSlot(key, run, options, shared)
  options.defer?.(computing.catch(() => {}))
  return computing
}

async function computeInSlot<T>(
  key: string,
  run: () => Promise<T>,
  { background = false, defer, unneeded }: GatedOptions,
  shared: Gate | undefined,
): Promise<T | ComputedElsewhere<T>> {
  const { gate, grant } = await askGate(shared, (g) => g.acquire(key, background))
  if ('result' in grant) return new ComputedElsewhere(JSON.parse(grant.result) as T)
  if ('refused' in grant) {
    if (background) throw new SlotUnavailable()
    throw new D1Refused(REFUSALS[grant.refused])
  }
  const { lease } = grant
  const release = async (outcome: Release): Promise<void> => {
    const told = giveBack(gate, lease, outcome)
    if (defer) defer(told)
    else await told
  }
  if (unneeded?.()) {
    await release({})
    throw new ComputeUnneeded()
  }
  const startedAt = Date.now()
  let value: T
  try {
    value = await run()
  } catch (error) {
    await release({ overloaded: isD1Overload(error) })
    throw error
  }
  const ms = Date.now() - startedAt
  // The route's name only: the rest of the key is its build, input and stamps.
  if (ms >= SLOW_COMPUTE_MS) logEvent('warn', 'compute_slow', { key: key.split(/[@#]/)[0], ms })
  await release({ result: JSON.stringify(value) })
  return value
}

/** An export page that got no slot, or was not asked for because D1 is being left alone. */
export class ExportRefused extends D1Refused {
  constructor(readonly refusal: Exclude<Refusal, 'computing'>) {
    super(refusal === 'busy' ? 'every export slot was busy' : REFUSALS.paused)
  }
}

/** Between one refused ask and the next, for a page that is waited for. */
const EXPORT_RETRY_MS = 1_000

export interface ExportReadOptions {
  /** The request's waitUntil, so a reader who goes away mid-page still gives the slot back. */
  defer?: (promise: Promise<unknown>) => void
  /**
   * How long a refused read keeps asking. None for a file's first page, which can still be
   * refused with a status. A later one is waited for: refusing it cuts the file off.
   */
  patienceMs?: number
}

/**
 * `run`'s value, read in one of the gate's export slots. The only way /export may read D1:
 * a crawl of every table at once took D1 down for the readers beside it, because each file
 * was read the moment it was asked for. Throws ExportRefused when no slot came free, and a
 * 503 when D1 failed, after telling every isolate to leave it alone if it was overloaded.
 */
export async function gatedExportRead<T>(
  run: () => Promise<T>,
  { defer, patienceMs = 0 }: ExportReadOptions = {},
  shared: Gate | undefined = sharedGate(),
): Promise<T> {
  const giveUpAt = Date.now() + patienceMs
  for (;;) {
    const reading = readInExportSlot(run, shared)
    defer?.(reading.catch(() => {}))
    try {
      return await reading
    } catch (error) {
      if (!(error instanceof ExportRefused) || Date.now() >= giveUpAt) throw error
    }
    await new Promise((resolve) => setTimeout(resolve, EXPORT_RETRY_MS))
  }
}

async function readInExportSlot<T>(run: () => Promise<T>, shared: Gate | undefined): Promise<T> {
  if (isD1Paused()) throw new ExportRefused('paused')
  const { gate, grant } = await askGate(shared, (g) => g.acquireExport())
  if ('refused' in grant) throw new ExportRefused(grant.refused)
  let overloaded = false
  try {
    return await run()
  } catch (error) {
    overloaded = isD1Overload(error)
    pauseOnOverload(error)
    throw asDatabaseFault(error)
  } finally {
    await giveBack(gate, grant.lease, { overloaded })
  }
}
