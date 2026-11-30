import { afterEach, describe, expect, it } from 'vitest'

import { judgeCostUsd } from '../server/pipeline/judge/api-run'

const NOW = new Date('2026-11-30T12:00:00.000Z')

function mapStore(): CacheStore & { map: Map<string, unknown> } {
  const map = new Map<string, unknown>()
  return {
    map,
    get: async (key) => map.get(key) ?? null,
    set: async (key, value) => void map.set(key, value),
  }
}

afterEach(() => setEventSender(null))

describe('requestJudgeRun', () => {
  it('schedules one judge.run a settle later, and collapses requests until it is due', async () => {
    const sent: { type: string; delay?: number }[] = []
    setEventSender({
      send: async (body, options) =>
        void sent.push({ type: body.type, delay: options?.delaySeconds }),
    })
    const store = mapStore()
    expect(await requestJudgeRun(store, NOW)).toBe('scheduled')
    expect(await requestJudgeRun(store, new Date(NOW.getTime() + 30_000))).toBe('already')
    expect(sent).toEqual([{ type: 'judge.run', delay: JUDGE_SETTLE_SECONDS }])
    // Once the run is due, the next request schedules another.
    const later = new Date(NOW.getTime() + (JUDGE_SETTLE_SECONDS + 1) * 1000)
    expect(await requestJudgeRun(store, later)).toBe('scheduled')
    expect(sent).toHaveLength(2)
  })

  it('reports unsent without a queue, and never throws on a broken store', async () => {
    expect(await requestJudgeRun(mapStore(), NOW)).toBe('unsent')
    const broken: CacheStore = {
      get: async () => {
        throw new Error('kv down')
      },
      set: async () => {},
    }
    expect(await requestJudgeRun(broken, NOW)).toBe('failed')
  })
})

describe('the judge spend ledger', () => {
  it('adds each run to its UTC day and starts over the next', async () => {
    const store = mapStore()
    expect(await judgeSpentToday(store, NOW)).toBe(0)
    await recordJudgeSpend(store, NOW, 0.4)
    expect(await recordJudgeSpend(store, NOW, 0.35)).toBeCloseTo(0.75)
    expect(await judgeSpentToday(store, new Date('2026-12-01T00:00:01.000Z'))).toBe(0)
  })

  it('caps at the daily figure, and 0 means no cap', () => {
    expect(overJudgeCap(4.99, 5)).toBe(false)
    expect(overJudgeCap(5, 5)).toBe(true)
    expect(overJudgeCap(500, 0)).toBe(false)
  })

  it('prices a run at Opus 5.5 rates, the cache write at twice input', () => {
    const usd = judgeCostUsd({
      input_tokens: 20_000,
      output_tokens: 10_000,
      cache_read_input_tokens: 11_000,
      cache_creation_input_tokens: 0,
    })
    expect(usd).toBeCloseTo(0.08 + 0.2 + 0.0022)
    expect(
      judgeCostUsd({
        input_tokens: 0,
        output_tokens: 0,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 1_000_000,
      }),
    ).toBe(8)
  })
})
