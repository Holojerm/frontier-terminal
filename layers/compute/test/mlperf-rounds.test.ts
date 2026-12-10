import { beforeEach, describe, expect, it } from 'vitest'

import {
  MLPERF_ROUND_UNLISTED_KIND,
  mlperfRoundQuestions,
  nextMlperfRounds,
  watchMlperfRounds,
} from '../server/pipeline/mlperf-rounds'
import { MLPERF_HELD_ROUNDS, MLPERF_ROUNDS, mlperfUrl } from '../server/recipes/mlperf-inference'
import { TERMINAL_OPS_SEVERITY } from '#layers/core/server/utils/terminal-ops-severity'
import { missing, ok, wipe } from '#layers/core/test/pipeline/harness'

// The round watch: which files it asks for, one a tick, and the ops event a
// published file raises. The fetcher is a fake; the lists are the recipe's own.

const RAW = 'https://raw.githubusercontent.com/mlcommons/inference_results_'
const HOUR = 60 * 60_000
const QUESTIONS = mlperfRoundQuestions()
const ROUND = QUESTIONS.length * HOUR
/** A tick whose turn is the first question. */
const T0 = new Date(Math.ceil(Date.parse('2026-12-11T00:00:00Z') / ROUND) * ROUND)
const tick = (n: number) => new Date(T0.getTime() + n * HOUR)

const events = () => db.select().from(schema.opsEvents)

/** Answers 200 for the URLs in `published`, 404 for the rest, and records what was asked. */
const github = (published: readonly string[], asked: string[] = []): SourceFetcher => {
  return async (s) => {
    asked.push(s.url)
    return published.includes(s.url) ? ok('{}') : missing
  }
}

describe('the questions', () => {
  it('asks for the next minor and the next major round after the newest one known, read or held', () => {
    expect(nextMlperfRounds(['v5.1', 'v6.0'])).toEqual(['v6.1', 'v7.0'])
    expect(nextMlperfRounds(['v6.1', 'v5.0', 'v6.0'])).toEqual(['v6.2', 'v7.0'])
    expect(nextMlperfRounds(['v9.1', 'v10.0'])).toEqual(['v10.1', 'v11.0'])
    expect(() => nextMlperfRounds(['6.1'])).toThrow(/not vMAJOR.MINOR/)
  })

  it('asks for a next round by its summary or its license, and for a held round by the file it lacked', () => {
    expect(QUESTIONS.map((q) => q.url)).toEqual([
      `${RAW}v6.2/main/summary_results.json`,
      `${RAW}v6.2/main/LICENSE.md`,
      `${RAW}v7.0/main/summary_results.json`,
      `${RAW}v7.0/main/LICENSE.md`,
      `${RAW}v5.0/main/LICENSE.md`,
      `${RAW}v6.1/main/summary_results.json`,
    ])
    expect(QUESTIONS.map((q) => q.held)).toEqual([false, false, false, false, true, true])
    // Never a round the recipe reads, and never the file a held round already has.
    const read = MLPERF_ROUNDS.map((r) => r.round)
    expect(QUESTIONS.filter((q) => read.includes(q.round))).toEqual([])
  })

  it('moves on once a round is listed or held', () => {
    const listed = mlperfRoundQuestions(
      [...MLPERF_ROUNDS, { round: 'v6.1' }],
      MLPERF_HELD_ROUNDS.filter((r) => r.round !== 'v6.1'),
    )
    expect(listed.some((q) => q.round === 'v6.1')).toBe(false)
    const held = mlperfRoundQuestions(MLPERF_ROUNDS, [
      ...MLPERF_HELD_ROUNDS,
      { round: 'v7.0', lacks: 'LICENSE.md' },
    ])
    expect(held.filter((q) => q.round === 'v7.0').map((q) => q.url)).toEqual([
      `${RAW}v7.0/main/LICENSE.md`,
    ])
    expect(held.filter((q) => !q.held).map((q) => q.round)).toEqual([
      'v7.1',
      'v7.1',
      'v8.0',
      'v8.0',
    ])
  })
})

describe('watchMlperfRounds', () => {
  beforeEach(() => wipe(schema.opsEvents))

  it('makes one request a tick and gets through every question in as many ticks', async () => {
    const asked: string[] = []
    for (let n = 0; n < QUESTIONS.length; n++) {
      const answer = await watchMlperfRounds(db, { fetcher: github([], asked), now: tick(n) })
      expect(answer.status).toBe('absent')
      expect(asked).toHaveLength(n + 1)
    }
    expect(asked).toEqual(QUESTIONS.map((q) => q.url))
    expect(await events()).toEqual([])
  })

  it('spools a warning when the next round’s repository has a file, and reads nothing from it', async () => {
    const license = `${RAW}v7.0/main/LICENSE.md`
    const turn = QUESTIONS.findIndex((q) => q.url === license)
    const answer = await watchMlperfRounds(db, { fetcher: github([license]), now: tick(turn) })
    expect(answer).toMatchObject({ round: 'v7.0', file: 'LICENSE.md', status: 'published' })
    const spooled = await events()
    expect(spooled.map((e) => e.kind)).toEqual([MLPERF_ROUND_UNLISTED_KIND])
    expect(spooled[0]!.detail).toBe(
      `MLPerf Inference v7.0 is published and unaudited: ${license} answers 200 (https://github.com/mlcommons/inference_results_v7.0)`,
    )
    expect(await db.select().from(schema.recipeObservations)).toEqual([])
    // The finding stands: it is spooled again each time its turn comes round.
    await watchMlperfRounds(db, {
      fetcher: github([license]),
      now: tick(turn + QUESTIONS.length),
    })
    expect(await events()).toHaveLength(2)
  })

  it('spools the same warning when a held round gains the file it lacked', async () => {
    const summary = mlperfUrl('v6.1')
    const turn = QUESTIONS.findIndex((q) => q.url === summary)
    await watchMlperfRounds(db, { fetcher: github([summary]), now: tick(turn) })
    const spooled = await events()
    expect(spooled.map((e) => e.kind)).toEqual([MLPERF_ROUND_UNLISTED_KIND])
    expect(spooled[0]!.detail).toBe(
      `MLPerf Inference v6.1 was held for lacking summary_results.json, and ${summary} now answers 200`,
    )
  })

  it('says nothing when GitHub does not answer the question', async () => {
    const refused: SourceFetcher = async () => ({ ok: false, status: 503, detail: 'HTTP 503' })
    expect((await watchMlperfRounds(db, { fetcher: refused, now: T0 })).status).toBe('unread')
    const thrown: SourceFetcher = async () => {
      throw new Error('network')
    }
    expect((await watchMlperfRounds(db, { fetcher: thrown, now: T0 })).status).toBe('unread')
    expect(await events()).toEqual([])
  })

  it('is a warning whose action asks for the audit', () => {
    const policy = TERMINAL_OPS_SEVERITY[MLPERF_ROUND_UNLISTED_KIND]!
    expect(policy.severity).toBe('warning')
    expect(policy.action).toContain('Audit the repository')
    expect(policy.action).toContain('MLPERF_ROUNDS')
    expect(policy.action).toContain('MLPERF_HELD_ROUNDS')
  })
})
