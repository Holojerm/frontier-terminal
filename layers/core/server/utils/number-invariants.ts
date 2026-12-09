// Number invariants: rules a published figure must keep on live data.
//
// A unit test proves a parser on the bytes captured that day. It says nothing about the
// rows production holds a week later, which is where the 2026-12 page audits kept finding
// wrong numbers: two forward calls on one key, a range that prints one figure twice, two
// pages totalling the same thing differently. Each rule here reads the payload a public
// route serves and returns the rows that break it. ops:watch runs them once a day and
// spools an ops event per broken rule, so fleet reports it the day it happens.
//
// Adding a figure to more than one page, or fixing a wrong number, means adding its rule
// to the owning layer's server/invariants.ts, listed in server/registries/number-invariants.ts.

export interface NumberInvariant<T> {
  /** Kebab-case and stable: the ops event leads with it and a fix names it. */
  id: string
  /** The rule as one sentence, read by whoever opens the alert. */
  rule: string
  /** The served payload the rule is about. */
  read: () => Promise<T>
  /** One line per row that breaks the rule; empty when it holds. */
  broken: (payload: T) => string[]
}

export interface RunnableInvariant {
  id: string
  rule: string
  run: () => Promise<string[]>
}

/** Closes a rule over its payload type, so rules about different payloads share one list. */
export const invariant = <T>(i: NumberInvariant<T>): RunnableInvariant => ({
  id: i.id,
  rule: i.rule,
  run: async () => i.broken(await i.read()),
})

export const NUMBER_INVARIANT_BROKEN_KIND = 'number_invariant_broken'
export const NUMBER_INVARIANT_UNREAD_KIND = 'number_invariant_unread'

const RAN_KEY = 'invariants:ran'
// ops:watch ticks every 30 minutes; an hour under a day keeps the run near the same hour.
export const NUMBER_INVARIANTS_EVERY_SECONDS = 23 * 60 * 60

export interface InvariantRun {
  checked: number
  broken: { id: string; rows: number }[]
  unread: string[]
}

const SHOWN = 3

/** The event detail: the rule, how many rows break it, and the first few. */
export function invariantDetail(i: Pick<RunnableInvariant, 'id' | 'rule'>, rows: string[]): string {
  const more = rows.length > SHOWN ? ` (+${rows.length - SHOWN} more)` : ''
  return `${i.id}: ${i.rule} ${rows.length} broken: ${rows.slice(0, SHOWN).join('; ')}${more}`
}

/**
 * One ops:watch tick. Runs every rule when a day has passed since the last run and spools
 * an event per broken rule; a rule whose payload can't be read spools its own kind and
 * never hides the others. Null when the day's run is already done.
 */
export async function checkNumberInvariants(
  spool: (event: OpsEventInput) => Promise<void>,
  marker: LockStore,
  invariants: readonly RunnableInvariant[],
  now: Date = new Date(),
): Promise<InvariantRun | null> {
  if ((await marker.get(RAN_KEY)) !== null) return null
  // Marked first: a run that dies on the Worker's limits waits a day, not 30 minutes.
  await marker.put(RAN_KEY, now.toISOString(), NUMBER_INVARIANTS_EVERY_SECONDS)
  const run: InvariantRun = { checked: invariants.length, broken: [], unread: [] }
  for (const i of invariants) {
    let rows: string[]
    try {
      rows = await i.run()
    } catch (error) {
      run.unread.push(i.id)
      await spool({ kind: NUMBER_INVARIANT_UNREAD_KIND, detail: `${i.id}: ${String(error)}` })
      continue
    }
    if (rows.length === 0) continue
    run.broken.push({ id: i.id, rows: rows.length })
    await spool({ kind: NUMBER_INVARIANT_BROKEN_KIND, detail: invariantDetail(i, rows) })
  }
  return run
}
