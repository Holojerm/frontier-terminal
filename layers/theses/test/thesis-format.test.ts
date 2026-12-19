import { describe, expect, it } from 'vitest'

import { BELOW_CUT_REASON } from '../../adoption/shared/utils/below-cut'
import { THESES } from '../server/theses/registry'

describe('measured values', () => {
  it('reads the unit off the shape of the detail the signal recorded', () => {
    expect(valueKind({ ratios: { anthropic: 1.87 }, compare: 1.4 })).toBe('ratio')
    expect(valueKind({ shares: { anthropic: 0.264 }, compare: null })).toBe('share')
    expect(valueKind({ by_department: { Sales: 3 }, compare: null })).toBe('count')
    expect(valueKind({ compare: null })).toBe('plain')
    expect(valueKind(null)).toBe('plain')
  })

  it('formats a ratio, a share, and a count', () => {
    expect(formatValue('ratio', 1.87)).toBe('1.87×')
    expect(formatValue('ratio', 0.5)).toBe('0.50×')
    expect(formatValue('share', 0.264)).toBe('26.4%')
    expect(formatValue('share', 0.25)).toBe('25%')
    expect(formatValue('count', 1234.4)).toBe('1,234')
    expect(formatValue('plain', 0.123456)).toBe('0.1235')
  })

  it('names each lab beside the figure it shares a reading with', () => {
    const rows = detailRows({
      window: { from: '2026-10-01', to: '2026-10-07' },
      ratios: { anthropic: 1.87, openai: 1.2 },
      compare: 1.2,
    })
    expect(rows).toEqual([
      { label: 'Window', value: 'Oct 1, 2026 to Oct 7, 2026' },
      { label: 'Each priced lab', value: 'Anthropic 1.87× · OpenAI 1.20×' },
    ])
    expect(detailRows(undefined)).toEqual([])
  })

  it('says which lab joined a sum and the job board it moved from', () => {
    const rows = detailRows({
      lab_set_changed: { added: ['xai'], removed: [] },
      board_changed: { xai: { from: 'xAI Greenhouse jobs', to: 'SpaceX Greenhouse jobs' } },
    })
    expect(rows).toEqual([
      { label: 'Labs counted changed', value: 'xAI joined' },
      {
        label: 'Job board changed',
        value: 'xAI, from xAI Greenhouse jobs to SpaceX Greenhouse jobs',
      },
    ])
  })

  it('names both token shares, so the ratio checks against /rankings', () => {
    const rows = detailRows({
      ratios: { anthropic: 3.7084 },
      token_share: 0.1252561352855396,
      priced_token_share: 0.13376059423693937,
      lab_set_changed: { added: ['alibaba', 'deepseek'], removed: [] },
    })
    expect(rows).toContainEqual({
      label: 'Token share',
      value: '13.4% of the priced labs’ tokens · 12.5% of all nine labs’',
    })
    expect(rows).toContainEqual({
      label: 'Labs counted changed',
      value: 'Alibaba, DeepSeek joined',
    })
  })

  it('prints a year-over-year level in its own unit', () => {
    expect(
      detailRows({
        value: 44.73,
        base_value: 16.53,
        base_date: '2025-10-01',
        level_unit: 'percent',
        level_of: 'Ramp businesses',
        rivals: {},
      }),
    ).toEqual([
      { label: 'Value', value: '44.7% of Ramp businesses' },
      { label: 'A year earlier', value: '16.5% (Oct 1, 2025)' },
    ])
    expect(detailRows({ value: 1.2e9, base_value: 6e8, base_date: '2025-06-30' })).toEqual([
      { label: 'Value', value: '$1,200M' },
      { label: 'A year earlier', value: '$600M (Jun 30, 2025)' },
    ])
  })

  it('reads the Ramp claim as a percent level', () => {
    const claim = THESES.flatMap((t) => t.claims).find(
      (c) => c.id === 'anthropic-enterprise-growth',
    )
    expect(claim?.spec).toMatchObject({ level: { unit: 'percent', of: 'Ramp businesses' } })
  })

  it('says when the comparator could not be compared, rather than dropping it', () => {
    const why = 'OpenAI had no priced tokens in the window, so it could not be compared.'
    const rows = detailRows({
      ratios: { anthropic: 1.87 },
      compare: null,
      compare_unavailable: why,
    })
    expect(rows).toContainEqual({ label: 'Not compared', value: why })
  })

  it('names the labs below OpenRouter’s top-50 cut rather than printing them at 0%', () => {
    const rows = detailRows({
      shares: { anthropic: 0.12, openai: 0.07 },
      below_cut: ['xai', 'mistral'],
    })
    expect(rows).toEqual([
      { label: 'Each lab', value: 'Anthropic 12% · OpenAI 7%' },
      { label: 'Not disclosed', value: 'xAI, Mistral', reason: BELOW_CUT_REASON },
    ])
  })

  it('prints a token volume at its scale, with every lab’s tokens beside it', () => {
    expect(formatValue('tokens', 17_690_789_869_622)).toBe('17.7T tokens')
    const rows = detailRows({
      tokens: { anthropic: 17_690_789_869_622, deepseek: 167_786_834_146_497 },
      below_cut: ['xai'],
      compare: null,
    })
    expect(rows).toEqual([
      { label: 'Each lab’s tokens', value: 'Anthropic 17.7T · DeepSeek 168T' },
      { label: 'Not disclosed', value: 'xAI', reason: BELOW_CUT_REASON },
    ])
  })
})

describe('judged facts', () => {
  it('renders a price cut readably', () => {
    expect(
      factRows({
        model_slug: 'gpt-5',
        input_before: 10,
        input_after: 6,
        output_before: null,
        output_after: null,
        cut_pct: 40,
      }),
    ).toEqual([
      { label: 'Model', value: 'gpt-5' },
      { label: 'Cut', value: '−40%' },
      { label: 'Input per Mtok', value: '$10.00 → $6.00' },
    ])
  })

  it('renders an incident, and says so when it is still open', () => {
    const rows = factRows({
      title: 'Elevated errors on the API',
      impact: 'major',
      started_at: '2026-10-08T01:00:00Z',
      resolved_at: null,
      hours: 3.5,
    })
    expect(rows.map((r) => r.label)).toEqual(['Title', 'Impact', 'Started', 'Resolved', 'Duration'])
    expect(rows.find((r) => r.label === 'Duration')?.value).toBe('3.5 h')
    expect(rows.find((r) => r.label === 'Resolved')?.value).toBe('not yet')
    expect(rows.find((r) => r.label === 'Title')?.value).toBe('Elevated errors on the API')
  })

  it('says an incident impact is not disclosed when its feed states none', () => {
    const rows = factRows({
      title: 'Elevated errors on the API',
      impact: null,
      started_at: '2026-10-08T01:00:00Z',
      resolved_at: '2026-10-08T04:30:00Z',
      hours: 3.5,
    })
    expect(rows.find((r) => r.label === 'Impact')).toMatchObject({
      value: 'Not disclosed',
      reason: expect.stringContaining('states no impact'),
    })
  })

  it('keeps a fact it has no label for, and drops a null one', () => {
    expect(factRows({ severity_note: 'high', kind: null })).toEqual([
      { label: 'Severity note', value: 'high' },
    ])
  })
})

describe('thesis listing', () => {
  it('counts statuses worst first and omits empty ones', () => {
    const claims = [
      { status: 'holding' },
      { status: 'unresolved' },
      { status: 'holding' },
      { status: 'broken' },
    ] as const
    expect(statusCounts(claims)).toEqual([
      { status: 'broken', n: 1 },
      { status: 'holding', n: 2 },
      { status: 'unresolved', n: 1 },
    ])
  })

  it('lists one page per registered thesis', () => {
    const pages = thesisPages(THESES)
    expect(pages.map((p) => p.path)).toEqual(THESES.map((t) => `/theses/${t.id}`))
    expect(pages[0]?.title).toMatch(/thesis$/)
  })

  it('builds the repo links from the repo URL', () => {
    const repo = 'https://github.com/Holojerm/frontier-terminal'
    expect(journalUrl(repo, 'docs/theses/anthropic.md')).toBe(
      `${repo}/blob/main/docs/theses/anthropic.md`,
    )
    expect(datasetRequestUrl(repo)).toBe(`${repo}/issues/new?template=dataset-request.yml`)
  })
})
