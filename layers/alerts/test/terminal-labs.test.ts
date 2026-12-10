import { describe, expect, it } from 'vitest'

import { alertLinks } from '../shared/utils/alert-links'

const change = (over: Partial<ChangeView>): ChangeView => ({
  id: 'c',
  entity_key: 'k',
  entity_type: 'job',
  provider: 'openai',
  change_type: 'added',
  detected_at: '2026-09-20T06:00:00Z',
  summary: '',
  diff: [],
  source_url: 'https://example.com',
  fetched_at: '2026-09-20T06:00:00Z',
  ...over,
})

describe('alertLabs / alertAxis', () => {
  it('reads lab and axis off the cited rows, not the prose', () => {
    const alert = { changes: [change({}), change({ provider: 'openai' })] }
    expect(alertLabs(alert)).toEqual(['openai'])
    expect(alertAxis(alert)).toBe('hiring')
  })

  it('puts a filed hyperscaler fact on the exposure axis', () => {
    expect(alertAxis({ changes: [change({ entity_type: 'filed_fact' })] })).toBe('exposure')
  })

  it('puts capex guidance and its checks on the exposure axis', () => {
    expect(alertAxis({ changes: [change({ entity_type: 'guidance' })] })).toBe('exposure')
    expect(alertAxis({ changes: [change({ entity_type: 'guidance_check' })] })).toBe('exposure')
  })

  it('puts a GPU rental median on the compute axis, with its move as the figure', () => {
    const alert = {
      changes: [
        change({
          entity_type: 'gpu_price',
          provider: 'other',
          change_type: 'modified',
          diff: [{ field: 'median', before: '4.75', after: '4.275' }],
        }),
      ],
    }
    expect(alertAxis(alert)).toBe('compute')
    expect(alertDelta(alert)).toBe('−10% median')
  })

  it('is null when the rows resolve to nothing or disagree', () => {
    expect(alertAxis({ changes: [] })).toBeNull()
    expect(
      alertAxis({ changes: [change({ entity_type: 'job' }), change({ entity_type: 'model' })] }),
    ).toBeNull()
  })

  it('reads a prospectus alert (revenue lines beside its offering and risk factors) as revenue', () => {
    // The 2026-11-19 424B4 prospectus-floor alert: one offering row, five revenue
    // rows, one risk-factors row. Two SEC axes, one filing: its Topic was "—".
    const alert = {
      changes: [
        change({ entity_type: 'offering', provider: 'anthropic' }),
        ...Array.from({ length: 5 }, () =>
          change({ entity_type: 'revenue', provider: 'anthropic' }),
        ),
        change({ entity_type: 'risk_factors', provider: 'anthropic' }),
      ],
    }
    expect(alertAxis(alert)).toBe('revenue')
    expect(alertAxis({ changes: [change({ entity_type: 'offering' })] })).toBe('sec')
    // Revenue beside an axis that isn't the filing's still disagrees.
    expect(
      alertAxis({
        changes: [change({ entity_type: 'revenue' }), change({ entity_type: 'job' })],
      }),
    ).toBeNull()
  })
})

describe('alertDelta', () => {
  it('nets a hiring batch', () => {
    const alert = {
      changes: [change({}), change({}), change({ change_type: 'removed' })],
    }
    expect(alertDelta(alert)).toBe('+2 −1 roles')
  })

  it('reads a reprice as a percent on the input price', () => {
    const alert = {
      changes: [
        change({
          entity_type: 'model',
          change_type: 'modified',
          diff: [{ field: 'input_per_mtok', before: '2', after: '1' }],
        }),
      ],
    }
    expect(alertDelta(alert)).toBe('−50% in')
  })

  it('names a listing and a delisting', () => {
    expect(alertDelta({ changes: [change({ entity_type: 'model' })] })).toBe('new SKU')
    expect(
      alertDelta({
        changes: [
          change({ entity_type: 'model', change_type: 'removed' }),
          change({ entity_type: 'model', change_type: 'removed' }),
        ],
      }),
    ).toBe('2 delisted')
  })

  it('has nothing to say about a filing', () => {
    expect(alertDelta({ changes: [change({ entity_type: 'filing' })] })).toBeNull()
  })
})

describe('clipHeadline', () => {
  it('cuts at a word and never mid-token', () => {
    const long =
      'xAI adds nine "Data Center" roles in one batch, all Memphis power-generation positions'
    const clipped = clipHeadline(long, 40)
    expect(clipped.length).toBeLessThanOrEqual(41)
    expect(clipped.endsWith('…')).toBe(true)
    expect(clipped).not.toMatch(/\s…$/)
  })

  it('leaves a short headline alone', () => {
    expect(clipHeadline('short')).toBe('short')
  })
})

describe('alertLinks', () => {
  it('sends an incident alert to its lab, that lab’s incidents, alerts like it and the feed', () => {
    const alert = {
      changes: [
        change({ entity_type: 'incident', provider: 'xai', entity_key: 'incident:xai:ps_1' }),
      ],
    }
    expect(alertLinks(alert)).toEqual([
      { label: 'xAI', to: '/labs/xai' },
      { label: 'All xAI incidents', to: '/incidents?lab=xai#incidents' },
      { label: 'Alerts like this', to: '/alerts?lab=xai&topic=incidents' },
      { label: 'Atom feed', to: '/alerts.xml', external: true },
    ])
  })

  it('links one cited filing to its EDGAR index, and an outside company to no lab', () => {
    const alert = {
      changes: [
        change({
          entity_type: 'filing',
          provider: 'other',
          entity_key: 'filing:0001628280-26-077534',
          source_url: 'https://data.sec.gov/submissions/CIK0001181412.json',
        }),
      ],
    }
    expect(alertLinks(alert).map((l) => l.to)).toEqual([
      'https://www.sec.gov/Archives/edgar/data/1181412/000162828026077534/0001628280-26-077534-index.htm',
      '/revenue',
      '/alerts?topic=sec',
      '/alerts.xml',
    ])
  })
})
