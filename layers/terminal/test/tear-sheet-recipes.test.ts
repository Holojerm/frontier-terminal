import { describe, expect, it } from 'vitest'

import { monthYear } from '../../core/shared/utils/terminal-format'
import { buildTearSheet } from '../app/utils/tear-sheet'
import type { RecipeInputs } from '../app/utils/tear-sheet-recipes'

const AT = '2026-11-23T18:02:49.613Z'
const cite = (recipe_id: string, label: string, url: string): RecipeCitation => ({
  recipe_id,
  label,
  source_url: url,
  fetched_at: AT,
})

const months = Array.from({ length: 13 }, (_, i) => {
  const d = new Date(Date.UTC(2025, 9 + i, 1))
  return d.toISOString().slice(0, 10)
})
/** A year earlier, the eleven months between blank, then the newest month. */
const ramp = ([then, now]: [number, number]) => [then, ...Array<null>(11).fill(null), now]

const week = (w: string, total: number, partial = false) => ({
  week: w,
  days: partial ? 5 : 7,
  total,
  partial,
  retrospective: false,
})

const download = (over: Partial<AdoptionData['downloads'][number]>) => ({
  recipe_id: 'npm-x',
  lab: 'anthropic' as const,
  registry: 'npm' as const,
  package: 'x',
  kind: 'sdk' as const,
  last_28d: 100,
  prior_28d: null,
  through: '2026-11-23',
  weekly: [],
  normalized_last_28d: null,
  normalized_prior_28d: null,
  normalized: [],
  share_28d: null,
  share: [],
  series: { normalized: null, share: null },
  source: cite('npm-x', 'npm x', 'https://api.npmjs.org/downloads/range/x'),
  ...over,
})

const inputs: RecipeInputs = {
  adoption: {
    ramp: {
      months,
      series: [
        { key: 'overall', label: 'Any AI vendor', lab: null, values: ramp([50, 56.8]) },
        { key: 'anthropic', label: 'Anthropic', lab: 'anthropic', values: ramp([40.2, 44.78]) },
      ],
      release_seen: '2026-11-19',
      data_version: null,
      source: cite('ramp-ai-index', 'Ramp AI Index', 'https://ramp.com/data/ai-index'),
    },
    downloads: [
      download({
        recipe_id: 'pypi-anthropic',
        registry: 'PyPI',
        package: 'anthropic',
        last_28d: 199_679_855,
        prior_28d: 169_970_064,
      }),
      download({ recipe_id: 'npm-sdk', package: '@anthropic-ai/sdk', last_28d: 278_445_713 }),
      download({ recipe_id: 'npm-new', package: 'new-pkg', kind: 'agent', last_28d: null }),
      download({ recipe_id: 'npm-openai', lab: 'openai', package: 'openai' }),
    ],
    agent_prs: [
      {
        recipe_id: 'gh-claude-code',
        lab: 'anthropic',
        agent: 'Claude Code',
        query: '',
        days: [],
        weekly: [week('2026-11-09', 1_600_000), week('2026-11-16', 2_000_000)],
        source: cite('gh-claude-code', 'GitHub search', 'https://api.github.com/search/issues'),
      },
    ],
    caveats: {
      ramp: 'Ramp caveat.',
      downloads: 'Downloads caveat.',
      normalized: 'Normalized caveat.',
      share: 'Share caveat.',
      agent_prs: 'Agent PRs caveat.',
    },
  },
  pay: {
    boards: [
      {
        recipe_id: 'pay-anthropic',
        lab: 'anthropic',
        date: '2026-11-25',
        roles_on_board: 635,
        cells: [
          {
            key: 'all',
            label: 'All roles',
            median: 361_250,
            p25: 290_000,
            p75: 435_000,
            n: 486,
            departments: null,
            previous: { date: '2026-11-18', median: 350_000 },
          },
          {
            key: 'research',
            label: 'Research',
            median: 445_000,
            p25: 400_000,
            p75: 560_000,
            n: 61,
            departments: ['Research'],
            previous: null,
          },
        ],
        source: cite(
          'pay-anthropic',
          'Anthropic job board',
          'https://boards-api.greenhouse.io/v1/boards/anthropic/jobs',
        ),
      },
    ],
    caveat: 'Pay caveat.',
  },
  limits: {
    pages: [
      {
        recipe_id: 'limits-anthropic',
        lab: 'anthropic',
        covers: 'Anthropic, per model and usage tier',
        metrics: ['RPM', 'ITPM'],
        rows: [
          {
            model: 'Claude Opus 5.5',
            tier: 'Start',
            values: { RPM: 50, ITPM: 30_000 },
            text: null,
          },
          { model: 'Claude Opus 5.5', tier: 'Build', values: { RPM: 1000 }, text: null },
        ],
        snapshot: '2026-11-10',
        previous: '2026-11-06',
        changed: 18,
        source: cite(
          'limits-anthropic',
          'Anthropic rate limits',
          'https://docs.claude.com/rate-limits',
        ),
      },
    ],
    caveat: 'Limits caveat.',
  },
  datacenters: {
    snapshot: '2026-11-23',
    labs: [
      {
        lab: 'anthropic',
        mw: 1247,
        h100e: 1_098_726.6,
        sites: 3,
        shared: 1,
        names: ['New Carlisle', 'Lake Mariner', 'Rainier'],
        elsewhere: [
          { name: 'Colossus 2', mw: 946, labs: ['xai'] },
          { name: 'Colossus 1', mw: 340, labs: ['xai'] },
        ],
      },
      {
        lab: 'mistral',
        mw: 0,
        h100e: 0,
        sites: 1,
        shared: 0,
        names: ['EcoDataCenter 2'],
        elsewhere: [],
      },
    ],
    speculative_only: ['google'],
    source: cite(
      'epoch-data-centers',
      'Epoch AI, AI data centers',
      'https://epoch.ai/data/data_centers/data_centers.csv',
    ),
    caveat: 'Epoch caveat.',
  },
}

describe('tear sheet recipe sections', () => {
  const sheet = buildTearSheet('anthropic', inputs)
  const refOf = (url: string) => sheet.sources.find((s) => s.url === url)!.n

  it('reads the lab’s Ramp share for the newest month, against a year earlier, cited to Ramp', () => {
    expect(sheet.adoption[0]).toEqual({
      label: 'US businesses on Ramp paying it',
      value: '44.8%',
      delta: '+4.6 pp vs Oct 2025',
      lines: ['Oct 2026, from Ramp’s release first stored 2026-11-19. Any AI vendor: 56.8%.'],
      gap: null,
      ref: refOf('https://ramp.com/data/ai-index'),
    })
  })

  it('prints a coding agent’s newest whole week against the week before', () => {
    expect(sheet.adoption[1]).toMatchObject({
      label: 'Public PRs by Claude Code, a week',
      value: '2,000,000',
      delta: '+25% on the week before',
      lines: ['Week of Nov 16, 2026.'],
    })
  })

  it('states the gap for an agent GitHub’s search no longer finds, not a week of 0', () => {
    const silent = structuredClone(inputs)
    const agent = silent.adoption!.agent_prs[0]!
    // Last found PR on Nov 12, then current days of 0 through Nov 29.
    agent.days = Array.from({ length: 20 }, (_, i) => ({
      date: `2026-11-${String(10 + i).padStart(2, '0')}`,
      value: i < 3 ? 250_000 : 0,
    }))
    agent.weekly = [week('2026-11-09', 750_000), week('2026-11-16', 0), week('2026-11-23', 0)]
    const fig = buildTearSheet('anthropic', silent).adoption[1]!
    expect(fig.value).toBeNull()
    expect(fig.gap).toEqual(agentPrGap(agent, '2026-11-29'))
    expect(fig.gap?.reason).toBe('GitHub’s search has found none of its PRs since Nov 12, 2026.')
  })

  it('never compares a week with days missing', () => {
    const partial = structuredClone(inputs)
    partial.adoption!.agent_prs[0]!.weekly[1] = week('2026-11-16', 1_000_000, true)
    const fig = buildTearSheet('anthropic', partial).adoption[1]!
    expect(fig.delta).toBeNull()
    expect(fig.lines).toEqual(['Week of Nov 16, 2026, 5 of 7 days on record.'])
  })

  it('lists only the lab’s packages, largest first, with the gap for a short record', () => {
    expect(
      sheet.downloads.rows.map((r) => [r.package, r.registry, r.last, r.change?.value ?? null]),
    ).toEqual([
      ['@anthropic-ai/sdk', 'npm', '278M', null],
      ['anthropic', 'PyPI', '200M', '+17.5%'],
      ['new-pkg', 'npm', null, null],
    ])
    // No prior window is a stated gap in the cell; no window at all is the row's gap, and
    // both are the resolvers /rankings' table calls.
    expect(sheet.downloads.rows[0]!.change?.gap).toEqual(
      downloadChangeGap(inputs.adoption!.downloads.find((d) => d.package === '@anthropic-ai/sdk')!),
    )
    expect(sheet.downloads.rows[0]!.gap).toBeNull()
    expect(sheet.downloads.rows[2]).toMatchObject({
      change: null,
      gap: downloadWindowGap({ package: 'new-pkg', last_28d: null }),
    })
    expect(sheet.downloads.gap).toBeNull()
  })

  it('prints each pay cell with its band count and its change since the last read', () => {
    expect(sheet.pay.rows.map((r) => [r.label, r.median, r.range, r.bands, r.change])).toEqual([
      ['All roles', '$361K', '$290K–$435K', '486 of 635', '+3.2% since Nov 18, 2026'],
      ['Research', '$445K', '$400K–$560K', '61', 'First read Nov 25, 2026'],
    ])
    expect(sheet.pay.rows[0]!.ref).toBe(
      refOf('https://boards-api.greenhouse.io/v1/boards/anthropic/jobs'),
    )
  })

  it('counts the published limits and dates the last change', () => {
    expect(sheet.limits.rows).toEqual([
      {
        key: 'limits-anthropic',
        covers: 'Anthropic, per model and usage tier',
        limits: '3',
        change: '18 changed on Nov 10, 2026',
        ref: refOf('https://docs.claude.com/rate-limits'),
      },
    ])
  })

  it('states Epoch’s power with its sites, and carries Epoch’s license line', () => {
    expect(sheet.power).toMatchObject({
      value: '1,247 MW',
      lines: [
        '1.10M H100-equivalents across 3 sites, 1 shared with another user. Not counted here: Colossus 2 and Colossus 1, xAI’s sites.',
        'Largest: New Carlisle, Lake Mariner, Rainier. Epoch’s data of 2026-11-23.',
      ],
      gap: null,
    })
    expect(sheet.citations).toContain('Data-center power: CC BY 4.0, Epoch AI.')
  })

  it('prints the caveat of every recipe dataset it shows', () => {
    expect(sheet.caveats.map((c) => c.text)).toEqual([
      'Ramp caveat.',
      'Downloads caveat.',
      'Agent PRs caveat.',
      'Pay caveat.',
      'Epoch caveat.',
      'Limits caveat.',
    ])
  })

  it('numbers each recipe source once in the shared list', () => {
    expect(new Set(sheet.sources.map((s) => s.url)).size).toBe(sheet.sources.length)
    expect(sheet.sources.map((s) => s.n)).toEqual(sheet.sources.map((_, i) => i + 1))
  })
})

describe('monthYear', () => {
  it('names a series month in UTC, and passes a malformed one through', () => {
    expect(monthYear('2026-10-01')).toBe('Oct 2026')
    expect(monthYear('2026-13-01')).toBe('2026-13-01')
  })
})

describe('tear sheet recipe gaps', () => {
  it('prints a zero-MW site as a real zero, still citing Epoch', () => {
    const power = buildTearSheet('mistral', inputs).power
    expect(power.value).toBe('0 MW')
    expect(power.gap).toBeNull()
    expect(power.lines).toEqual([
      '1 site, none online yet: EcoDataCenter 2. Epoch’s data of 2026-11-23.',
    ])
    expect(power.ref).toBe(1)
  })

  it('names the speculative-only gap and the lab Epoch doesn’t name', () => {
    expect(buildTearSheet('google', inputs).power.gap?.reason).toContain('#speculative')
    expect(buildTearSheet('xai', inputs).power.gap?.title).toBe('Not disclosed')
  })

  it('states every recipe gap for a lab no recipe reads, and prints no caveat', () => {
    const sheet = buildTearSheet('deepseek', inputs)
    expect(sheet.adoption).toEqual([
      expect.objectContaining({
        value: null,
        gap: expect.objectContaining({ title: 'Not disclosed' }),
      }),
    ])
    expect(sheet.downloads.gap?.title).toBe('Not covered')
    expect(sheet.pay.gap?.title).toBe('Not covered')
    expect(sheet.limits.gap?.title).toBe('Not covered')
    expect(sheet.caveats).toEqual([])
    expect(sheet.citations).toEqual([])
    expect(sheet.sources).toEqual([])
  })

  it('builds with no recipe payload at all', () => {
    const sheet = buildTearSheet('mistral', {})
    expect(sheet.adoption.map((f) => f.gap?.title)).toEqual(['Not readable'])
    expect(sheet.power.gap?.title).toBe('Not readable')
    expect(sheet.pay.rows).toEqual([])
    expect(sheet.caveats).toEqual([])
  })
})
