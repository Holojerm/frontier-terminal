import type { PollScope } from '../utils/contracts'
import type { FetchSource } from '../utils/pipeline-sources'
import type { Recipe } from '../recipes/contract'
import { SCOPE_ENTRIES, SIX_HOURLY_ENTRIES } from '#server/registries/scopes'

// Which sources each cron tick polls. The policy is here; each domain's
// ScopeEntry says which sources ride which tick (server/registries/scopes.ts ›
// SCOPE_ENTRIES).
//
//   edgar   */30 * * * *          SEC feeds and the vendors' model catalogs, where
//                                 latency matters ('edgar' is the stored name).
//   fast    9,24,39,54 * * * *    what changes within the hour and is small: status
//                                 pages, the newsroom feeds (recipes with cadence
//                                 'fast'), OpenRouter's model list, Meta's model pages.
//   survey  0 * * * *             every include source but the fast, careers and
//                                 filings ticks'. It re-checks edgar's sources, so a
//                                 stalled edgar tick stays covered. Its six-hourly
//                                 share (SIX_HOURLY_ENTRIES, and recipes with cadence
//                                 'six-hourly') rides only the 00/06/12/18 UTC ticks:
//                                 series with one row a day or longer, and pages that
//                                 never change once read.
//   careers 17 */6 * * *          the careers feeds too big to share the survey.
//   filings 47 */6 * * *          the registration filings (~14 MB prospectuses).
//
// A Worker invocation has 128 MB, and a payload is held as bytes, as a string
// and again while hashed and archived; google-careers' first tick killed the
// survey for memory, losing every source not yet recorded. So big sources get
// their own tick, on minutes no other trigger uses. The fast tick's minutes
// are clear of every other trigger too, so it never waits on the poll lock
// behind a survey or an edgar tick.
//
// At the shared :00 instant edgar yields to the survey (poll.ts).

/** One domain's share of a tick's sources, in the order the tick polls them. */
export interface ScopeEntry {
  /** Sources named outright; each must be in sources.yaml. */
  sources?: readonly string[]
  /** Every other source whose id starts with one of these (derived sources), in sources order. */
  prefixes?: readonly string[]
  /**
   * Derived sources that ride the tick only until each has parsed once, while
   * `fresh` says the key after the prefix is still news at `now` (ISO).
   */
  untilParsed?: {
    prefixes: readonly string[]
    fresh: (key: string, now: string) => boolean
  }
}

/** The ticks with their own invocation: the survey leaves their sources to them. */
const OWN_TICK: readonly PollScope[] = ['fast', 'careers', 'filings']

const entriesOf = (scope: PollScope): readonly ScopeEntry[] => SCOPE_ENTRIES[scope] ?? []

const matches = (prefixes: readonly string[] | undefined, id: string) =>
  prefixes?.some((p) => id.startsWith(p)) ?? false

/** True when the entry names `id` or claims it by prefix. */
const claims = (entry: ScopeEntry, id: string) =>
  (entry.sources?.includes(id) ?? false) || matches(entry.prefixes, id)

const isSixHourlySource = (id: string) => SIX_HOURLY_ENTRIES.some((e) => claims(e, id))

/** True for a source that rides a tick only until it parses once (ScopeEntry.untilParsed). */
export function isUntilParsedSource(id: string): boolean {
  return Object.values(SCOPE_ENTRIES)
    .flatMap((entries) => entries ?? [])
    .some((e) => matches(e.untilParsed?.prefixes, id))
}

function freshUnparsed(entry: ScopeEntry, id: string, now: Date): boolean {
  const prefix = entry.untilParsed?.prefixes.find((p) => id.startsWith(p))
  return (
    prefix !== undefined && entry.untilParsed!.fresh(id.slice(prefix.length), now.toISOString())
  )
}

/**
 * The source ids a tick polls. `parsed` is the until-parsed sources that have
 * already parsed once (store.ts › sourcesWithGoodRun); the tick skips them.
 */
export function sourceIdsForScope(
  scope: PollScope,
  all: readonly FetchSource[],
  now: Date = new Date(),
  parsed: ReadonlySet<string> = new Set(),
): string[] {
  const ids = all.map((s) => s.source_id)
  if (scope === 'survey') {
    const own = OWN_TICK.flatMap(entriesOf)
    const sixHourly = isSixHourlyInstant(now)
    return ids.filter(
      (id) => !own.some((e) => claims(e, id)) && (sixHourly || !isSixHourlySource(id)),
    )
  }
  const entries = entriesOf(scope)
  const missing = entries.flatMap((e) => e.sources ?? []).filter((id) => !ids.includes(id))
  if (missing.length) {
    throw new Error(`${scope} scope names sources not in sources.yaml: ${missing.join(', ')}`)
  }
  return entries.flatMap((e) => [
    ...(e.sources ?? []),
    ...ids.filter((id) => matches(e.prefixes, id) && !e.sources?.includes(id)),
    ...ids.filter((id) => freshUnparsed(e, id, now) && !parsed.has(id)),
  ])
}

/**
 * The recipes a tick runs, in registry order: the fast tick takes those with
 * cadence 'fast'; the survey takes the rest, those with cadence 'six-hourly'
 * only at its six-hourly instants.
 */
export function recipesForScope(
  scope: 'fast' | 'survey',
  recipes: readonly Recipe[],
  now: Date,
): Recipe[] {
  if (scope === 'fast') return recipes.filter((r) => r.cadence === 'fast')
  const sixHourly = isSixHourlyInstant(now)
  return recipes.filter((r) => r.cadence === undefined || (sixHourly && r.cadence === 'six-hourly'))
}

/**
 * How often we say a source is checked, in minutes (/data#latency): the
 * edgar tick's sources every 30, the fast tick's every 15, the careers and
 * filings lanes' and the survey's six-hourly share every 360, everything else
 * on the hourly survey. A source that rides the edgar tick only until it
 * parses counts as the filings lane's.
 */
export function statedIntervalMinutes(sourceId: string): number {
  const on = (scope: PollScope) => entriesOf(scope).some((e) => claims(e, sourceId))
  if (on('edgar')) return 30
  if (on('fast')) return 15
  if (on('careers') || on('filings') || isSixHourlySource(sourceId)) return 360
  return 60
}

const HOUR_MS = 60 * 60 * 1000
const EDGAR_PERIOD_MS = HOUR_MS / 2
const TICK_MS = 5 * 60 * 1000

/** `now` rounded to the nearest edgar tick (30 min), as ms into its UTC day. */
function nearestEdgarTick(now: Date): number {
  const msIntoDay =
    now.getUTCHours() * HOUR_MS +
    now.getUTCMinutes() * 60_000 +
    now.getUTCSeconds() * 1000 +
    now.getUTCMilliseconds()
  return Math.round(msIntoDay / EDGAR_PERIOD_MS) * EDGAR_PERIOD_MS
}

/**
 * True when `now` is one of the survey's hourly instants (:00 UTC). The cron
 * fires on the minute and the task starts a few seconds later, so the time is
 * rounded to the nearest edgar tick (30 min) before the check, never compared
 * for equality. Pure; mirrors the two expressions in SCHEDULED_TASKS
 * (nuxt.config.ts).
 */
export function isSurveyInstant(now: Date): boolean {
  return nearestEdgarTick(now) % HOUR_MS === 0
}

/**
 * True on the half-hour ticks, when poll:edgar (and on the hour poll:survey)
 * runs. Rounded to the five-minute cron's own tick, so :25 and :35 are not. The
 * tasks on that cron that would collide with those polls, poll:tripwire and
 * publish:run, stand aside on it.
 */
export function isPollInstant(now: Date): boolean {
  const nearestTick = Math.round(now.getTime() / TICK_MS) * TICK_MS
  return nearestTick % EDGAR_PERIOD_MS === 0
}

/** True at the survey instants that also carry its six-hourly share: 00:00, 06:00, 12:00, 18:00 UTC. */
export function isSixHourlyInstant(now: Date): boolean {
  return nearestEdgarTick(now) % (6 * HOUR_MS) === 0
}
