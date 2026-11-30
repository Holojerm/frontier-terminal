import { recordOpsEvent } from '#server/utils/ops'
import { deriveSources } from '#server/registries/derived'
import type { PollScope } from '../utils/contracts'
import { withPollLock, type LockRetry, type LockStore } from '../utils/pipeline-lock'
import { manifestFixtures } from '../utils/fixture-provenance'
import { runRefresh, type RefreshDeps, type RefreshReport } from './refresh'
import { isSurveyInstant, isUntilParsedSource, sourceIdsForScope } from './scopes'
import { includeSources } from '../utils/pipeline-sources'
import { sourcesWithGoodRun } from '../utils/pipeline-store'

// What a poll task does, minus the bindings: claim the tick, take the lock,
// resolve the scope, run the refresh, log one line. At the shared :00 instant
// edgar yields without touching the lock, since the survey re-fetches its
// sources (scopes.ts); letting whichever won the lock run left pricing and
// hiring a whole survey period stale (2026-09-09).

export interface PollDeps extends Omit<RefreshDeps, 'db'> {
  db: RefreshDeps['db']
  lock: LockStore
  /** Overrides SURVEY_LOCK_RETRY, for tests only. */
  surveyLockRetry?: LockRetry
}

/**
 * How long the survey keeps trying for the lock: 5 × 15 s, well inside one
 * cron invocation. Covers KV's eventual consistency and a stale key from a
 * crashed tick (at most the 10-min TTL). Edgar and the fast tick never retry:
 * at the shared instant edgar has already yielded, and otherwise each one's
 * next tick is at most thirty minutes away. The six-hourly careers and filings
 * lanes retry the same way as the survey.
 */
const SURVEY_LOCK_RETRY: LockRetry = { retries: 5, delayMs: 15_000 }

/** The scopes whose lost tick costs an hour or more: they retry the lock and report a skip. */
const RETRYING: ReadonlySet<PollScope> = new Set(['survey', 'careers', 'filings'])

export type PollOutcome =
  | { status: 'ran'; result: RefreshReport }
  | { status: 'skipped'; heldBy: string }
  | { status: 'yielded'; to: 'survey' }

export async function runPoll(scope: PollScope, deps: PollDeps): Promise<PollOutcome> {
  const { lock, surveyLockRetry, ...refreshDeps } = deps
  const now = (deps.now ?? (() => new Date()))()

  // One line per tick, always: a quiet poll is still evidence the cron fired.
  if (scope === 'edgar' && isSurveyInstant(now)) {
    console.warn(JSON.stringify({ kind: 'poll_yielded', scope, to: 'survey' }))
    return { status: 'yielded', to: 'survey' }
  }

  const retry: LockRetry = RETRYING.has(scope)
    ? (surveyLockRetry ?? SURVEY_LOCK_RETRY)
    : { retries: 0, delayMs: 0 }
  const sources = [
    ...includeSources(deps.sourcesYaml, manifestFixtures),
    ...(await deriveSources(deps.db, deps.sourcesYaml)),
  ]
  const outcome = await withPollLock(
    lock,
    `${scope}@${now.toISOString()}`,
    async () =>
      runRefresh(
        refreshDeps,
        scope,
        sourceIdsForScope(
          scope,
          sources,
          now,
          await sourcesWithGoodRun(
            deps.db,
            sources.map((s) => s.source_id).filter(isUntilParsedSource),
          ),
        ),
      ),
    retry,
  )

  if (outcome.skipped) {
    console.warn(JSON.stringify({ kind: 'poll_skipped', scope, heldBy: outcome.heldBy }))
    // A skipped survey is an hour of stale hiring and the rest (six for the
    // careers and filings lanes), so the owner hears about it. A skipped edgar
    // or fast tick is covered by the next one, at most thirty minutes later.
    if (RETRYING.has(scope)) {
      await recordOpsEvent(deps.db, {
        kind: 'poll_skipped',
        detail: `${scope}: lock held by ${outcome.heldBy} after ${retry.retries} retries`,
      })
    }
    return { status: 'skipped', heldBy: outcome.heldBy }
  }

  const { result } = outcome
  console.warn(
    JSON.stringify({
      kind: 'poll_run',
      scope,
      started_at: result.started_at,
      sources: result.sources.length,
      failed: result.failed,
      statuses: Object.fromEntries(result.sources.map((s) => [s.source_id, s.status])),
    }),
  )
  return { status: 'ran', result }
}
