import { describe, expect, it } from 'vitest'

import { zeroedShares } from '../shared/utils/rankings-checks'

const share = (over: Partial<ProviderShare>) => ({
  provider: 'xai' as const,
  listed: true,
  tokens: 5e12,
  share: 0.02,
  prior_share: 0.01,
  delta_pp: 1,
  ...over,
})
const unlisted = { listed: false, tokens: 0, share: null, delta_pp: null }

describe('zeroedShares', () => {
  it('passes a listed lab with a share and an unlisted lab with none', () => {
    expect(zeroedShares([share({}), share({ ...unlisted, prior_share: 0.0005 })])).toEqual([])
  })

  // /rankings, 2026-12-09: a lab outside the top 50 printed 0% where its share is unknown.
  it('flags an unlisted lab that states a share or a change', () => {
    expect(zeroedShares([share({ ...unlisted, share: 0, delta_pp: -0.05 })])).toEqual([
      'xai: not in the top 50, yet states 0 tokens, share 0, change -0.05',
    ])
  })

  it('flags a change stated with one side missing', () => {
    expect(zeroedShares([share({ prior_share: null })])).toEqual([
      'xai: a change of 1 points with one side missing',
    ])
  })

  it('flags a listed lab whose tokens or share read zero', () => {
    expect(zeroedShares([share({ tokens: 0, share: 0, delta_pp: null })])).toEqual([
      'xai: listed, with 0 tokens and a share of 0',
    ])
  })
})
