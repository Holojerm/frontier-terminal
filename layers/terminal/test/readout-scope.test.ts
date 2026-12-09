import { describe, expect, it } from 'vitest'

import {
  READOUT_AXES,
  READOUT_GROUPS,
  newestAlert,
  powerCell,
  revenueScope,
} from '../app/utils/readout'
import { revenueOwner } from '../../companies/shared/utils/terminal-filings'

describe('READOUT_GROUPS', () => {
  it('puts every axis in one group, in the strip’s order', () => {
    expect(READOUT_GROUPS.flatMap((g) => [...g.axes])).toEqual([...READOUT_AXES])
  })
})

describe('newestAlert', () => {
  const row = (id: string, severity: 'info' | 'notable' | 'critical') => ({ id, severity })

  it('skips minor changes for the newest notable or critical row', () => {
    const rows = [row('role-added', 'info'), row('filing', 'critical'), row('sku', 'notable')]
    expect(newestAlert(rows)?.id).toBe('filing')
    expect(newestAlert([row('retitle', 'info'), row('sku', 'notable')])?.id).toBe('sku')
  })

  it('is null when a lab has only minor changes, or nothing', () => {
    expect(newestAlert([row('role-added', 'info'), row('retitle', 'info')])).toBeNull()
    expect(newestAlert([])).toBeNull()
  })
})

describe('powerCell', () => {
  const source = {
    recipe_id: 'epoch-data-centers',
    label: 'Epoch AI',
    source_url: 'https://epoch.ai/data/data-centers',
    fetched_at: '2026-11-19T06:00:00.000Z',
  }
  const site = (lab: string, mw: number, sites: number) =>
    ({ lab, mw, h100e: 0, sites, shared: 0, names: [] }) as DataCentersData['labs'][number]
  const data = (labs: DataCentersData['labs'], speculative: string[] = []) => ({
    labs,
    speculative_only: speculative as DataCentersData['speculative_only'],
    source,
  })

  it('prints megawatts with the site count and Epoch’s citation', () => {
    const c = powerCell('openai', 'OpenAI', data([site('openai', 1234.6, 3)]))
    expect(c.value).toBe('1,235 MW')
    expect(c.sub).toBe('3 sites · Epoch AI estimate')
    expect(c.source).toBe(source)
    expect(c.to).toBe('/labs/openai#companies')
    expect(c.gap).toBeNull()
  })
  it('prints a real zero for sites that draw no power yet, and says why', () => {
    const c = powerCell('xai', 'xAI', data([site('xai', 0, 1)]))
    expect(c.value).toBe('0 MW')
    expect(c.sub).toBe('1 site, none online yet · Epoch AI estimate')
    expect(c.gap).toBeNull()
  })
  it('tells a lab named only as speculative from one not named at all', () => {
    const speculative = powerCell('mistral', 'Mistral', data([], ['mistral'])).gap
    expect(speculative?.title).toBe('Not disclosed')
    expect(speculative?.reason).toContain('#speculative')
    const unnamed = powerCell('mistral', 'Mistral', data([])).gap
    expect(unnamed?.title).toBe('Not disclosed')
    expect(unnamed?.reason).toContain('names no data center with Mistral')
  })
  it('says the data is missing when the request failed', () => {
    expect(powerCell('openai', 'OpenAI', null).gap?.title).toBe('Not readable')
  })
})

const view = (filer: Partial<NonNullable<RevenueProviderView['filer']>>, disclosure = 'parent') =>
  ({ disclosure, filer }) as unknown as RevenueProviderView

describe('revenueScope', () => {
  it('says a segment figure is the parent’s segment', () => {
    expect(revenueScope(view({ segment_label: 'Google Cloud', ticker: 'GOOGL' }))).toBe(
      ' · parent segment',
    )
  })
  it('says a whole-parent figure is the parent’s, consolidated', () => {
    expect(revenueScope(view({ segment_label: null, ticker: 'SPCX' }))).toBe(
      ' · parent, consolidated',
    )
  })
  it('adds nothing for the lab’s own filing', () => {
    expect(revenueScope(view({ relation: 'issuer' }, 'issuer'))).toBe('')
    expect(revenueScope(null)).toBe('')
  })
})

describe('revenueOwner', () => {
  const p = (filer: Record<string, unknown> | null, disclosure = 'parent', display = 'xAI') => ({
    display,
    disclosure,
    filer: filer as never,
  })
  it('titles a parent’s figure by the parent, not the lab', () => {
    expect(
      revenueOwner(p({ ticker: 'SPCX', entity_name: 'Space Exploration Technologies Corp.' })),
    ).toEqual({ title: 'SpaceX, xAI’s parent', short: 'SpaceX' })
    expect(
      revenueOwner(
        p(
          { ticker: 'GOOGL', entity_name: 'Alphabet Inc.', segment_label: 'Google Cloud' },
          'parent',
          'Google',
        ),
      ),
    ).toEqual({ title: 'Google Cloud (Alphabet segment)', short: 'Google Cloud' })
  })
  it('keeps the lab’s name for its own filing', () => {
    expect(
      revenueOwner(p({ ticker: null, entity_name: 'Anthropic, PBC' }, 'issuer', 'Anthropic')),
    ).toEqual({ title: 'Anthropic', short: null })
  })
})
