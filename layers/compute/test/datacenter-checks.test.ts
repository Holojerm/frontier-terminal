import { describe, expect, it } from 'vitest'

import { miscountedPowerSites } from '../shared/utils/datacenter-checks'

const site = (name: string, mw: number) => ({
  name,
  mw,
  h100e: null,
  owner: '',
  users: '',
  country: '',
  debt: [],
})
const lab = (
  id: LabId,
  names: string[],
  mw: number,
  elsewhere: { name: string; mw: number; labs: LabId[] }[] = [],
) => ({ lab: id, mw, h100e: 0, sites: names.length, shared: 0, by_owner: 0, names, elsewhere })

const SITES = [site('Colossus 2', 1246), site('Colossus 1', 300), site('Abilene', 1200)]

describe('miscountedPowerSites', () => {
  it('passes a site set aside for the lab that counts it', () => {
    const labs = [
      lab('xai', ['Colossus 2'], 1246),
      lab('anthropic', ['Colossus 1'], 300, [{ name: 'Colossus 2', mw: 1246, labs: ['xai'] }]),
      lab('openai', ['Abilene'], 1200),
    ]
    expect(miscountedPowerSites({ sites: 3, total_mw: 2746, labs, site_list: SITES })).toEqual([])
  })

  // /power, 2026-12-09: Anthropic left Colossus 1 to SpaceXAI, which only leases it out.
  it('flags a site one lab leaves to another that does not count it', () => {
    const labs = [
      lab('xai', ['Colossus 2'], 1246),
      lab('anthropic', [], 0, [{ name: 'Colossus 1', mw: 300, labs: ['xai'] }]),
    ]
    expect(miscountedPowerSites({ sites: 3, total_mw: 2746, labs, site_list: SITES })).toEqual([
      "Colossus 1 (300 MW): anthropic leaves it to xai, which doesn't count it",
    ])
  })

  it('flags a site counted for two labs, a lab total off its sites, and a headline off the list', () => {
    const labs = [lab('xai', ['Colossus 2'], 1246), lab('anthropic', ['Colossus 2'], 1000)]
    expect(miscountedPowerSites({ sites: 3, total_mw: 3000, labs, site_list: SITES })).toEqual([
      'Colossus 2: counted for xai and anthropic',
      'anthropic: states 1000 MW over 1 sites, its 1 named sites add up to 1246',
      'headline: 3000 MW over 3 sites, the 3 listed add up to 2746',
    ])
  })
})
