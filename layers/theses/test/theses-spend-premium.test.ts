import { describe, expect, it } from 'vitest'

import { spendPremiumReadings } from '../server/theses/signals'

// Claim 1's ratio, one reading per trailing 7 days, each joined to the catalog
// as it stood on its last day. Anthropic routes 10 tokens a day at $3/$15,
// OpenAI 10 at $1/$5, DeepSeek 80 at $0.30/$1.20.

const prov = {
  source_url: 'https://openrouter.ai/api/v1/datasets/rankings-daily',
  fetched_at: '2026-12-08T06:00:00Z',
}
const sku = (provider: SkuPrice['provider'], slug: string, i: number, o: number): SkuPrice => ({
  entity_key: `model:${provider}:${slug}`,
  provider,
  model_slug: slug,
  tier: null,
  input_per_mtok: i,
  output_per_mtok: o,
  effective_from: null,
  source_url: 'https://example.com/pricing',
  fetched_at: '2026-12-01T00:00:00Z',
})
const DAYS = Array.from({ length: 9 }, (_, i) => `2026-12-0${i + 1}`)
const rows: RankingObservation[] = DAYS.flatMap((date) => [
  {
    date,
    provider: 'anthropic',
    model_permaslug: 'anthropic/claude-opus-5',
    total_tokens: 10,
    ...prov,
  },
  { date, provider: 'openai', model_permaslug: 'openai/gpt-6', total_tokens: 10, ...prov },
  {
    date,
    provider: 'deepseek',
    model_permaslug: 'deepseek/deepseek-flash',
    total_tokens: 80,
    ...prov,
  },
])
const base = [sku('anthropic', 'claude-opus-5', 3, 15), sku('openai', 'gpt-6', 1, 5)]
const deepseek = sku('deepseek', 'deepseek-flash', 0.3, 1.2)

describe('spendPremiumReadings', () => {
  it('reads every 7-day window against the catalog at its last day', () => {
    const asked: string[] = []
    // DeepSeek's price appears in the catalog on Dec 8.
    const catalogAt = (at: string) => {
      asked.push(at)
      return at >= '2026-12-08' ? [...base, deepseek] : base
    }
    const readings = spendPremiumReadings(rows, catalogAt, 'anthropic', 'openai')
    expect(readings.map((r) => r.date)).toEqual(['2026-12-07', '2026-12-08', '2026-12-09'])
    expect(asked[0]).toBe('2026-12-07T23:59:59.999Z')
    // Two priced labs: Anthropic is 3/4 of the dollars on 1/2 of the priced tokens.
    expect(readings[0]!.value).toBe(1.5)
    expect(readings[0]!.detail.compare).toBe(0.5)
    // DeepSeek priced: the midpoint of 3/6.4 (input) and 15/29.6 (output) of
    // the dollars, on 1/10 of the tokens.
    expect(readings[1]!.value).toBe(4.8775)
    expect(readings[1]!.detail).toMatchObject({ priced_token_share: 0.1, coverage: 1 })
    // The step is the priced set changing, not demand: the reading says which lab joined.
    expect(readings[0]!.detail.lab_set_changed).toBeNull()
    expect(readings[1]!.detail.lab_set_changed).toEqual({ added: ['deepseek'], removed: [] })
    expect(readings[2]!.detail.lab_set_changed).toBeNull()
  })

  // #1086: the daily run rewrites only its newest readings. On Dec 12, 2026 the
  // oldest one it rewrote was Nov 4, the day DeepSeek and Alibaba joined, so it
  // stored that day with no note under Nov 3's older reading (1.98 to 4.28).
  it('marks a priced-set change on the oldest reading a run returns', () => {
    const catalogAt = (at: string) => (at >= '2026-12-08' ? [...base, deepseek] : base)
    const unseeded = spendPremiumReadings(
      rows.filter((r) => r.date >= '2026-12-02'),
      catalogAt,
      'anthropic',
      'openai',
    )
    expect(unseeded[0]!.date).toBe('2026-12-08')
    expect(unseeded[0]!.detail.lab_set_changed).toBeNull()

    const readings = spendPremiumReadings(rows, catalogAt, 'anthropic', 'openai', '2026-12-08')
    expect(readings.map((r) => r.date)).toEqual(['2026-12-08', '2026-12-09'])
    expect(readings[0]!.detail.lab_set_changed).toEqual({ added: ['deepseek'], removed: [] })
    expect(readings[1]!.detail.lab_set_changed).toBeNull()
  })

  it('divides by the priced tokens, never by every lab’s tokens', () => {
    const [r] = spendPremiumReadings(rows, () => base, 'anthropic', 'openai')
    // DeepSeek unpriced: its 80% of tokens stays out of both shares.
    expect(r!.detail.token_share).toBe(0.1)
    expect(r!.detail.priced_token_share).toBe(0.5)
    expect(r!.value).toBe(1.5)
  })

  it('says when the comparator has nothing priced', () => {
    const [r] = spendPremiumReadings(rows, () => [base[0]!], 'anthropic', 'openai')
    expect(r!.detail.compare).toBeNull()
    expect(r!.detail.compare_unavailable).toMatch(/OpenAI had no priced tokens/)
  })
})
