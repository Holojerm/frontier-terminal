// MLPerf Inference datacenter results (Apache 2.0): the only public, reviewed
// tokens per second on named hardware. Kept: closed division, available systems,
// Server scenario, tokens/s. `value` is our per-accelerator division, which
// MLCommons doesn't review, so every surface says so and cites the result ID.
// Rounds arrive one per run, oldest first, then the newest is re-read. A round
// older than the newest stored is never read: adding one means clearing this
// recipe's rows, as migration 0062 did. A round is read only after its audit
// (license, summary file, result IDs); pipeline/mlperf-rounds.ts spools an ops
// event when MLCommons publishes one that neither list below names.

import type { Observation, Recipe } from '#layers/core/server/recipes/contract'

interface MlperfRound {
  round: string
  /** The day MLCommons announced the round's results. */
  published: string
}

/**
 * Oldest first: the rounds whose audit ended in "include"
 * (docs/source-audit.md, 2026-11-20 and 2026-12-10).
 */
export const MLPERF_ROUNDS: readonly MlperfRound[] = [
  { round: 'v5.1', published: '2025-09-09' },
  { round: 'v6.0', published: '2026-04-01' },
]

/** The file a round's repository must carry for this recipe to read it. */
export const MLPERF_SUMMARY_FILE = 'summary_results.json'
export const MLPERF_LICENSE_FILE = 'LICENSE.md'

interface MlperfHeldRound {
  round: string
  /** The file whose absence decided the audit; its appearance reopens it. */
  lacks: string
}

/**
 * Rounds audited and not read. v5.0's repository states no license. v6.1's
 * is Apache 2.0 but publishes summary.json, the submission checker's own
 * table, in place of the summary file: it carries no MLPerf result ID, and
 * MLCommons requires one in the footnote beside every result. v4.1 and earlier
 * publish no summary file at all and are not revisited.
 */
export const MLPERF_HELD_ROUNDS: readonly MlperfHeldRound[] = [
  { round: 'v5.0', lacks: MLPERF_LICENSE_FILE },
  { round: 'v6.1', lacks: MLPERF_SUMMARY_FILE },
]

export const mlperfRepo = (round: string) =>
  `https://github.com/mlcommons/inference_results_${round}`
export const mlperfFileUrl = (round: string, file: string) =>
  `https://raw.githubusercontent.com/mlcommons/inference_results_${round}/main/${file}`
export const mlperfUrl = (round: string) => mlperfFileUrl(round, MLPERF_SUMMARY_FILE)

/** The round a run reads: the oldest one newer than the newest stored, else the newest. */
export function nextMlperfRound(newest: string | null): MlperfRound {
  return MLPERF_ROUNDS.find((r) => newest === null || r.published > newest) ?? MLPERF_ROUNDS.at(-1)!
}

const MLPERF_LEGEND =
  'Result not verified by MLCommons Association. The MLPerf name and logo are registered and unregistered trademarks of MLCommons Association in the United States and other countries. All rights reserved. Unauthorized use strictly prohibited. See www.mlcommons.org for more information.'

/**
 * What MLCommons requires beside any use of a result it has not verified in
 * this form: suite, round, division and scenario, where and when the results
 * were retrieved, the unverified statement and the trademark legend. The
 * result IDs are printed on each row.
 */
export const mlperfFootnote = (round: string, retrieved: string): string =>
  `MLPerf® Inference ${round}, Datacenter, Closed division, Server scenario. Retrieved from ${mlperfRepo(round)} on ${retrieved}. Tokens per second per accelerator is our division of each result by its accelerator count. ${MLPERF_LEGEND}`

/**
 * The same footnote for a comparison across rounds, which the guidelines
 * allow between rounds MLCommons lists as compatible: each round's suite and
 * retrieval, and the basis of the comparison, since the change is ours too.
 */
export const mlperfRoundsFootnote = (rounds: readonly { round: string; retrieved: string }[]) =>
  `MLPerf® Inference ${rounds.map((r) => r.round).join(' and ')}, Datacenter, Closed division, Server scenario. Retrieved from ${rounds.map((r) => `${mlperfRepo(r.round)} on ${r.retrieved}`).join(' and ')}. Tokens per second per accelerator is our division of each result by its accelerator count, and the change between rounds is our comparison of those figures at the same accelerator count. The rounds compared are compatible for these benchmarks in the MLPerf Compatibility Table. ${MLPERF_LEGEND}`

interface Result {
  ID?: string
  Submitter?: string
  Availability?: string
  Category?: string
  Suite?: string
  System?: string
  Model?: string
  Scenario?: string
  Accelerator?: string
  Nodes?: number
  'a#'?: number | string
  /** From v6.0; earlier summaries give nodes and accelerators per node. */
  'Total Accelerators'?: number
  Performance_Result?: number
  Performance_Units?: string
  version?: string
}

/** v6.0 states the total, and it is nodes times accelerators per node on every result. */
const acceleratorsOf = (r: Result): number =>
  r['Total Accelerators'] ?? (Number(r.Nodes) || 0) * (Number(r['a#']) || 0)

export function extractMlperf(body: string): Observation[] {
  const doc = JSON.parse(body) as unknown
  if (!Array.isArray(doc) || !(doc as Result[]).some((r) => r.Suite === 'datacenter')) {
    throw new Error('not an MLPerf Inference summary')
  }
  const round = MLPERF_ROUNDS.find((r) => r.round === (doc as Result[])[0]?.version)
  if (!round) throw new Error(`round ${(doc as Result[])[0]?.version} is not listed`)
  const obs: Observation[] = []
  for (const r of doc as Result[]) {
    if (r.version !== round.round) throw new Error(`${r.ID}: round ${r.version} in ${round.round}`)
    if (r.Suite !== 'datacenter' || r.Category !== 'closed' || r.Availability !== 'available') {
      continue
    }
    if (r.Scenario !== 'Server' || r.Performance_Units !== 'Tokens/s') continue
    const n = acceleratorsOf(r)
    // A CPU-only system has no accelerator to divide by.
    if (!n) continue
    if (!r.ID || !r.Model || !r.Accelerator || !(Number(r.Performance_Result) > 0)) {
      throw new Error(`MLPerf result ${r.ID ?? '(no ID)'} is missing a field`)
    }
    obs.push({
      key: `${r.ID}|${r.Model}`,
      date: round.published,
      value: r.Performance_Result! / n,
      payload: {
        result_id: r.ID,
        round: round.round,
        model: r.Model,
        scenario: r.Scenario,
        submitter: r.Submitter ?? null,
        system: r.System ?? null,
        accelerator: r.Accelerator,
        accelerators: n,
        tokens_per_second: r.Performance_Result,
      },
    })
  }
  if (obs.length === 0) throw new Error('no datacenter Server result in tokens per second')
  return obs
}

export const MLPERF_INFERENCE: Recipe = {
  id: 'mlperf-inference-datacenter',
  company: 'frontier-labs',
  description: `MLPerf Inference datacenter results, rounds ${MLPERF_ROUNDS.map((r) => r.round).join(' and ')}: tokens per second per system and accelerator count (closed division, Server scenario)`,
  url: ({ newest }) => mlperfUrl(nextMlperfRound(newest).round),
  ext: 'json',
  extract: (body) => extractMlperf(body),
  license: `Apache License 2.0 (${MLPERF_ROUNDS.map((r) => `mlcommons/inference_results_${r.round}`).join(', ')}). MLPerf Results Messaging Guidelines apply to every use.`,
}
