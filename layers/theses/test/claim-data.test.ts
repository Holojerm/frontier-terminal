import { describe, expect, it } from 'vitest'

import { claimDataLinks } from '../shared/utils/claim-data'
import { ANTHROPIC_THESIS } from '../server/theses/anthropic'
import { THESES } from '../server/theses/registry'

describe('claimDataLinks', () => {
  const links = (n: number) => {
    const claim = ANTHROPIC_THESIS.claims.find((c) => c.n === n)!
    return claimDataLinks(claim.spec, 'anthropic').map((l) => l.to)
  }

  it('links each Anthropic claim to its dataset page, then the lab page tab', () => {
    expect(links(1)).toEqual(['/rankings', '/labs/anthropic?tab=demand'])
    expect(links(4)).toEqual(['/hiring#anthropic', '/labs/anthropic?tab=hiring'])
    expect(links(5)).toEqual(['/incidents', '/disclosures', '/labs/anthropic?tab=operations'])
    expect(links(7)).toEqual(['/rankings#developers', '/labs/anthropic?tab=demand'])
    expect(links(9)).toEqual(['/revenue', '/labs/anthropic?tab=revenue'])
  })

  it('links no lab page for a thesis on a listed company', () => {
    const cloudflare = THESES.find((t) => t.company === 'cloudflare')!
    for (const c of cloudflare.claims) {
      expect(claimDataLinks(c.spec, 'cloudflare').some((l) => l.to.startsWith('/labs/'))).toBe(
        false,
      )
    }
  })
})
