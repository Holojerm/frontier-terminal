import { describe, expect, it } from 'vitest'

const PROV = {
  source_url: 'https://platform.claude.com/pricing',
  fetched_at: '2026-09-22T18:01:00Z',
}

function point(
  kind: PricePoint['kind'],
  at: string,
  input: number | null,
  output: number | null,
): PricePoint {
  return {
    ...PROV,
    at,
    kind,
    basis: kind === 'archived' ? 'archived' : 'live',
    source_id: 'anthropic-pricing',
    input_per_mtok: input,
    cached_input_per_mtok: null,
    output_per_mtok: output,
    diff: [],
  }
}

function history(points: PricePoint[], extra: Partial<PriceHistoryData> = {}): PriceHistoryData {
  return {
    provider: 'anthropic',
    model_slug: 'claude-fable-5-1',
    tier: null,
    removed: false,
    points,
    ...extra,
  } as PriceHistoryData
}

describe('dayStamp in a lede', () => {
  it('always carries the year, as the New York date', () => {
    expect(dayStamp('2026-09-22T23:59:00Z')).toBe('Sep 22, 2026')
    expect(dayStamp('nope')).toBe('nope')
  })
})

describe('skuLede', () => {
  it('dates the price from the first observation of the current run', () => {
    const h = history([
      point('baseline', '2026-09-02T00:35:00Z', 15, 75),
      point('modified', '2026-09-08T06:00:00Z', 10, 50),
      point('current', '2026-11-01T00:00:00Z', 10, 50),
    ])
    expect(skuLede(h)).toBe(
      'Anthropic lists claude-fable-5-1 at $10.00 per million input tokens and $50.00 per million output tokens. That price has held since Sep 8, 2026.',
    )
  })

  it('only bounds the date from below when the run starts at our first check', () => {
    const h = history([point('baseline', '2026-09-02T00:35:00Z', null, 50)], { tier: 'batch' })
    expect(skuLede(h)).toBe(
      'Anthropic lists claude-fable-5-1 (batch) at $50.00 per million output tokens. That price has held since at least Sep 1, 2026.',
    )
  })

  it('does not date a price from a lone current point', () => {
    const h = history([point('current', '2026-10-12T18:11:00Z', 10, 50)])
    expect(skuLede(h)).toContain('since at least Oct 12, 2026.')
  })

  it('says delisted, with the last listed price', () => {
    const h = history(
      [
        point('added', '2026-09-02T00:35:00Z', 1, 5),
        point('removed', '2026-10-01T00:00:00Z', null, null),
      ],
      { removed: true },
    )
    expect(skuLede(h)).toBe(
      'Anthropic delisted claude-fable-5-1 on Sep 30, 2026. Its last listed price was $1.00 per million input tokens and $5.00 per million output tokens.',
    )
  })

  it('dates a delisting from the first catalog page to drop it (babbage-002)', () => {
    const h = history(
      [
        point('archived', '2024-06-07T15:10:29Z', 0.4, 0.4),
        point('current', '2026-09-22T12:02:35Z', null, null),
        point('removed', '2026-11-01T21:30:43Z', null, null),
        point('removed', '2026-11-02T21:30:04Z', null, null),
      ],
      { removed: true },
    )
    expect(delisting(h)?.at).toBe('2026-11-01T21:30:43Z')
    expect(skuLede(h)).toMatch(/^Anthropic delisted claude-fable-5-1 on Nov 1, 2026\./)
    expect(delisting({ ...h, removed: false })).toBeNull()
  })

  it('calls a page dropping a still-priced SKU no delisting (gpt-4.1)', () => {
    const h = history([
      point('baseline', '2026-08-25T11:10:40Z', null, null),
      point('current', '2026-09-22T06:01:55Z', 2, 8),
      point('removed', '2026-11-02T21:30:04Z', null, null),
    ])
    const dropped = h.points[2]!
    expect(pricePointEvent(h, dropped)).toBe('dropped from page')
    expect(pricePointEvent(h, h.points[1]!)).toBe('current')
    expect(skuLede(h)).toContain('That price has held since at least Sep 22, 2026.')
    // Once every page has dropped it, the first removal after its last price delists it.
    const gone = { ...h, removed: true }
    expect(pricePointEvent(gone, dropped)).toBe('delisted')
  })

  it('has nothing to say without a published price', () => {
    expect(skuLede(history([point('baseline', '2026-09-02T00:35:00Z', null, null)]))).toBeNull()
  })
})

describe('labLede', () => {
  const base: LabSummary = {
    lab: 'anthropic',
    display: 'Anthropic',
    flagship: null,
    revenue: { view: null, newest: null },
    demand: null,
    spend: null,
    hiring: { view: null, now: null, delta: null, days: null, since: null, cluster: null },
    incidents: null,
    alerts: [],
  }

  it('is null when there is nothing to state', () => {
    expect(labLede(base)).toBeNull()
  })

  it('names the lab once, then uses "It"', () => {
    const s = {
      ...base,
      flagship: {
        priced: true,
        row: { model_slug: 'claude-opus-5-5', input_per_mtok: 4, output_per_mtok: 20 },
      },
      revenue: {
        view: { disclosure: 'issuer' },
        newest: { val: 33_200_000_000, days: 272, end: '2026-09-30', form: 'S-1/A' },
      },
      demand: { share: 0.062 },
      hiring: { ...base.hiring, now: 681 },
    } as unknown as LabSummary
    expect(labLede(s)).toBe(
      'Anthropic’s flagship API model is claude-opus-5-5, at $4.00 per million input tokens and $20.00 per million output tokens. It reported $33.2B in revenue for the nine months ending Sep 30, 2026 (S-1/A filed with the SEC). It had 6.2% of all OpenRouter tokens over the last 7 days. It lists 681 open roles.',
    )
  })

  it('leaves out a parent company’s revenue and starts with the lab name', () => {
    const s = {
      ...base,
      display: 'Google',
      revenue: {
        view: { disclosure: 'parent' },
        newest: { val: 1e11, days: 91, end: '2026-09-30', form: '10-Q' },
      },
      hiring: { ...base.hiring, now: 1 },
    } as unknown as LabSummary
    expect(labLede(s)).toBe('Google lists 1 open role.')
  })
})
