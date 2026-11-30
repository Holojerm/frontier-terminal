// When the judge runs. A tick that stored something the judge reads (a poll
// lane's changes, an ingest's review rows) calls requestJudgeRun, which
// schedules one `judge.run` on the EVENTS queue a short settle later; the
// marker collapses a busy hour's requests into a run every settle or so. The
// consumer runs the judge:run task (layers/core/server/tasks/judge/run.ts),
// and the hourly cron runs it too, as the backstop for a lost message.
//
// Two guards, both in the task:
// - a KV lease, so the cron and a queued run never call the model on the same
//   changes at once (KV lag can still let two through; the cursor check in
//   submit.ts rejects the slower one's stale window);
// - a daily spend ledger: past NUXT_JUDGE_DAILY_USD, queued runs stand down
//   and only the hourly cron judges until the UTC day turns.

/** Long enough for the tick's own last writes and its siblings on the same cron to land. */
export const JUDGE_SETTLE_SECONDS = 90

/** One run streams for up to fourteen minutes (api-client.ts); the lease outlives it. */
export const JUDGE_LOCK = { key: 'judge:lock', ttlSeconds: 16 * 60 }

export const judgeSpendKey = (now: Date) => `judge:spend:${now.toISOString().slice(0, 10)}`

/**
 * Schedule a judge run unless one is already due by then. Never throws: it
 * runs after writes that already committed, and a lost request waits for the
 * hourly cron.
 */
export async function requestJudgeRun(
  store: CacheStore = kvStore,
  now: Date = new Date(),
  delaySeconds: number = JUDGE_SETTLE_SECONDS,
): Promise<'scheduled' | 'already' | 'unsent' | 'failed'> {
  try {
    return await scheduleDrain(store, 'judge.run', delaySeconds, now)
  } catch (error) {
    logEvent('warn', 'judge_request_failed', { error: String(error) })
    return 'failed'
  }
}

/** US dollars the judge has spent so far on `now`'s UTC day. */
export async function judgeSpentToday(store: CacheStore, now: Date): Promise<number> {
  const value = Number(await store.get(judgeSpendKey(now)))
  return Number.isFinite(value) ? value : 0
}

/** Adds one run's cost to its day; returns the day's new total. */
export async function recordJudgeSpend(store: CacheStore, now: Date, usd: number): Promise<number> {
  const total = (await judgeSpentToday(store, now)) + usd
  // Read-modify-write: two runs finishing together can drop one's cost, which
  // the lease makes rare and the cap tolerates.
  await store.set(judgeSpendKey(now), total, { ttl: 2 * 86_400 })
  return total
}

/** A cap of 0 or less is no cap. */
export function overJudgeCap(spentUsd: number, capUsd: number): boolean {
  return capUsd > 0 && spentUsd >= capUsd
}
