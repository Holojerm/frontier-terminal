import { describe, expect, it } from 'vitest'

import type { ProviderShare, RankingWeek } from '../shared/types/rankings'

// The region fold: each lab's share summed by where it is based, untracked labs kept as
// `other`, and a region with an unknown member left unknown rather than undercounted.

const share = (
  provider: ProviderShare['provider'],
  s: number | null,
  prior: number | null,
): ProviderShare => ({
  provider,
  display: provider,
  tokens: (s ?? 0) * 1000,
  listed: s !== null,
  share: s,
  prior_tokens: (prior ?? 0) * 1000,
  prior_share: prior,
  delta_pp: null,
})

describe('regionShares', () => {
  const labs = Object.keys(LAB_REGION) as LabId[]

  it('maps every tracked lab to one region', () => {
    expect(new Set(labs)).toEqual(new Set(LABS))
    expect(labs.filter((l) => LAB_REGION[l] === 'eu')).toEqual(['mistral'])
  })

  it('sums each region and keeps the rest as other, adding up to the whole', () => {
    const shares = [
      share('openai', 0.3, 0.32),
      share('anthropic', 0.2, 0.18),
      share('google', 0.1, 0.1),
      share('xai', 0.05, 0.05),
      share('meta', 0.02, 0.02),
      share('deepseek', 0.12, 0.1),
      share('alibaba', 0.05, 0.04),
      share('moonshot', 0.03, 0.03),
      share('mistral', 0.03, 0.04),
      share('other', 0.1, 0.12),
    ]
    const r = regionShares(shares)
    expect(r.map((x) => x.region)).toEqual(['us', 'china', 'eu', 'other'])
    expect(r[0]).toMatchObject({
      display: 'US labs',
      labs: ['openai', 'anthropic', 'google', 'xai', 'meta'],
      tokens: 670,
    })
    expect(r[0]!.share).toBeCloseTo(0.67, 10)
    expect(r[1]!.delta_pp).toBeCloseTo(3, 10)
    expect(r[3]).toMatchObject({ labs: [], share: 0.1 })
    expect(r.reduce((a, x) => a + x.share!, 0)).toBeCloseTo(1, 10)
  })

  it('sums the measured members, null only when none was, and prior null without a prior window', () => {
    // xAI below OpenRouter's top-50 cut (null) leaves the US the labs that placed.
    const r = regionShares([
      share('openai', 0.2, null),
      share('xai', null, null),
      share('mistral', null, null),
    ])
    expect(r[0]).toMatchObject({ share: 0.2, delta_pp: null })
    expect(r[2]).toMatchObject({ share: null, prior_share: null, delta_pp: null })
  })
})

describe('regionWeeks', () => {
  it('folds each week the same way', () => {
    const week: RankingWeek = {
      week: '2026-11-30',
      from: '2026-11-30',
      to: '2026-12-03',
      days: 4,
      tokens: {} as RankingWeek['tokens'],
      total: 100,
      share: {
        openai: 0.4,
        anthropic: 0.2,
        google: 0.1,
        xai: null,
        meta: 0,
        deepseek: 0.1,
        alibaba: 0.05,
        moonshot: 0.05,
        mistral: 0.05,
        other: 0.05,
      },
    }
    const [w] = regionWeeks([week])
    expect(w).toMatchObject({ week: '2026-11-30', days: 4 })
    expect(w!.share.us).toBeCloseTo(0.7, 10)
    expect(w!.share.china).toBeCloseTo(0.2, 10)
    expect(w!.share.eu).toBeCloseTo(0.05, 10)
    expect(w!.share.other).toBeCloseTo(0.05, 10)
    const [empty] = regionWeeks([{ ...week, share: { ...week.share, mistral: null } }])
    expect(empty!.share.eu).toBeNull()
  })
})
