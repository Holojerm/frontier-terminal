// The MLPerf round watch. The recipe reads only the rounds its lists name, and
// a round is added by hand after an audit, so without this a new round would
// go unread until someone thought to look. On the recipe's ticks, one request
// asks raw.githubusercontent.com (the recipe's own host; anonymous, and outside
// the GitHub API's shared per-IP limit) for one file: a license or summary
// file in the repository the next round would use, or the file a held round
// lacked. A 200 spools mlperf_round_unlisted. Nothing is read from the round:
// the event asks for the audit.
//
// The questions take turns by the hour, so each comes round every
// `questions.length` ticks and a standing finding repeats at that pace until
// the round is listed or held.

import {
  MLPERF_HELD_ROUNDS,
  MLPERF_LICENSE_FILE,
  MLPERF_ROUNDS,
  MLPERF_SUMMARY_FILE,
  mlperfFileUrl,
  mlperfRepo,
} from '../recipes/mlperf-inference'

export const MLPERF_ROUND_UNLISTED_KIND = 'mlperf_round_unlisted'

const HOUR_MS = 60 * 60_000

interface MlperfRoundQuestion {
  round: string
  file: string
  url: string
  /** True for a round already audited and held; false for one not yet audited. */
  held: boolean
}

interface MlperfRoundAnswer extends MlperfRoundQuestion {
  /** `unread`: neither a 200 nor a 404, so the question waits for its next turn. */
  status: 'published' | 'absent' | 'unread'
}

const versionOf = (round: string): [number, number] => {
  const m = /^v(\d+)\.(\d+)$/.exec(round)
  if (!m) throw new Error(`MLPerf round ${round} is not vMAJOR.MINOR`)
  return [Number(m[1]), Number(m[2])]
}

/**
 * The rounds that could follow the newest one known: MLCommons has published
 * two a year, vN.0 and vN.1, so the next is the next minor or the next major.
 */
export function nextMlperfRounds(known: readonly string[]): string[] {
  const [major, minor] = known
    .map(versionOf)
    .reduce((a, b) => (b[0] > a[0] || (b[0] === a[0] && b[1] > a[1]) ? b : a))
  return [`v${major}.${minor + 1}`, `v${major + 1}.0`]
}

/**
 * Every question the watch asks. A next round is asked for by either file an
 * audit would look for first: v5.1 was published with the summary and no
 * license, v6.1 with a license and no summary.
 */
export function mlperfRoundQuestions(
  read: readonly { round: string }[] = MLPERF_ROUNDS,
  held: readonly { round: string; lacks: string }[] = MLPERF_HELD_ROUNDS,
): MlperfRoundQuestion[] {
  const question = (round: string, file: string, isHeld: boolean) => ({
    round,
    file,
    url: mlperfFileUrl(round, file),
    held: isHeld,
  })
  const next = nextMlperfRounds([...read, ...held].map((r) => r.round))
  return [
    ...next.flatMap((round) =>
      [MLPERF_SUMMARY_FILE, MLPERF_LICENSE_FILE].map((file) => question(round, file, false)),
    ),
    ...held.map((r) => question(r.round, r.lacks, true)),
  ]
}

/** Ask this hour's question; spool an event when the file is there. Never throws. */
export async function watchMlperfRounds(
  db: PipelineDb,
  deps: { fetcher: SourceFetcher; now: Date },
  questions: readonly MlperfRoundQuestion[] = mlperfRoundQuestions(),
): Promise<MlperfRoundAnswer> {
  const q = questions[Math.floor(deps.now.getTime() / HOUR_MS) % questions.length]!
  const res = await deps
    .fetcher({ source_id: 'mlperf-round-watch', url: q.url, ext: q.file.split('.').pop()! })
    .catch(() => null)
  if (res?.ok) {
    await recordOpsEvent(db, {
      kind: MLPERF_ROUND_UNLISTED_KIND,
      detail: q.held
        ? `MLPerf Inference ${q.round} was held for lacking ${q.file}, and ${q.url} now answers 200`
        : `MLPerf Inference ${q.round} is published and unaudited: ${q.url} answers 200 (${mlperfRepo(q.round)})`,
    })
    return { ...q, status: 'published' }
  }
  return { ...q, status: res?.status === 404 ? 'absent' : 'unread' }
}
