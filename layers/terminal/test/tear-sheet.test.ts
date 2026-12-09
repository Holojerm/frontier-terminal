import { describe, expect, it } from 'vitest'

import {
  buildTearSheet,
  exposurePeriod,
  exposureValue,
  priceChangeLabel,
  shortUrl,
  SHEET_ALERTS,
  truthInput,
} from '../app/utils/tear-sheet'
import { cellDelta, priceCitation } from '../../pricing/app/utils/price-display'

const AT = '2026-11-04T18:00:03.511Z'

const delta = (d: Partial<PriceDeltaView>): PriceDeltaView => ({
  change_type: 'modified',
  detected_at: '2026-10-07T22:00:17.461Z',
  input_before: null,
  input_after: null,
  output_before: null,
  output_after: null,
  cached_before: null,
  cached_after: null,
  source_url: 'https://example.com/pricing',
  fetched_at: AT,
  ...d,
})

describe('shortUrl', () => {
  it('drops the scheme, www and query, and keeps a short path whole', () => {
    expect(shortUrl('https://www.anthropic.com/pricing?x=1')).toBe('anthropic.com/pricing')
  })
  it('cuts a long path to the host and its last segment', () => {
    expect(
      shortUrl(
        'https://www.sec.gov/Archives/edgar/data/789019/000119312526436133/msft-20260930_htm.xml',
      ),
    ).toBe('sec.gov/…/msft-20260930_htm.xml')
  })
  it('clips to the limit, and passes an unparseable string through clipped', () => {
    expect(shortUrl('https://example.com/a/very-long-final-segment-name', 20)).toBe(
      'example.com/…/very-…',
    )
    expect(shortUrl('not a url', 40)).toBe('not a url')
  })
})

describe('priceChangeLabel', () => {
  it('says when nothing has changed since tracking began', () => {
    expect(priceChangeLabel(null)).toBe('None on record')
  })
  it('dates a listing and a delisting', () => {
    expect(priceChangeLabel(delta({ change_type: 'added' }))).toBe('Listed Oct 7, 2026')
    expect(priceChangeLabel(delta({ change_type: 'removed' }))).toBe('Delisted Oct 7, 2026')
  })
  it('prints each side that moved, with its percent', () => {
    expect(
      priceChangeLabel(
        delta({ input_before: 3, input_after: 2, output_before: 15, output_after: 10 }),
      ),
    ).toBe('In $3.00 → $2.00 (−33.3%), out $15.00 → $10.00 (−33.3%) on Oct 7, 2026')
    expect(priceChangeLabel(delta({ output_before: 10, output_after: 12 }))).toBe(
      'Out $10.00 → $12.00 (+20%) on Oct 7, 2026',
    )
  })
  it('says the price held when the edit was elsewhere on the row', () => {
    expect(
      priceChangeLabel(
        delta({ input_before: 2, input_after: 2, output_before: 10, output_after: 10 }),
      ),
    ).toBe('Edited Oct 7, 2026, same price')
  })
  it('names a cached-input move rather than calling the price unchanged', () => {
    expect(priceChangeLabel(delta({ cached_before: 0.5, cached_after: 0.25 }))).toBe(
      'Cached $0.50 → $0.25 (−50%) on Oct 7, 2026',
    )
  })
})

describe('cellDelta', () => {
  const moved = (d: Partial<PriceDeltaView>) =>
    cellDelta(cell({ priced: true, row: row({ delta: delta(d) }) }))
  it('reads the field that moved, never a held input as 0%', () => {
    expect(moved({ input_before: 2, input_after: 2, output_before: 10, output_after: 8 })).toBe(
      '−20% out',
    )
    expect(moved({ input_before: 3, input_after: 2, output_before: 15, output_after: 15 })).toBe(
      '−33.3% in',
    )
    expect(moved({ input_before: 1, input_after: 1, cached_before: 0.1, cached_after: 0.2 })).toBe(
      '+100% cached',
    )
  })
  it('names every field that moved: gemini-4-carbon doubled all three on Dec 1', () => {
    expect(
      moved({
        input_before: 2,
        input_after: 4,
        output_before: 10,
        output_after: 20,
        cached_before: 0.1,
        cached_after: 0.2,
      }),
    ).toBe('+100% in, out, cached')
    expect(moved({ input_before: 3, input_after: 2, output_before: 15, output_after: 12 })).toBe(
      '−33.3% in, −20% out',
    )
  })
  it('says the price held when no price field moved', () => {
    expect(moved({ input_before: 2, input_after: 2, output_before: 10, output_after: 10 })).toBe(
      'same price',
    )
  })
  it('prints both sides when there is no base for a percent', () => {
    expect(moved({ output_before: null, output_after: 8 })).toBe('out no price → $8.00')
  })
  it('says nothing for a listing or a row with no change', () => {
    expect(moved({ change_type: 'added' })).toBeNull()
    expect(cellDelta(cell({ row: row({}) }))).toBeNull()
  })
})

describe('exposure formatting', () => {
  it('reads dollars, a stake and a share count as filed', () => {
    expect(exposureValue({ unit: 'USD' }, 13_000_000_000)).toBe('$13.0B')
    expect(exposureValue({ unit: 'pure' }, 0.27)).toBe('27%')
    expect(exposureValue({ unit: 'shares' }, 164_000_000)).toBe('164,000,000 shares')
  })
  it('names a balance date, a quarter and a longer flow', () => {
    expect(exposurePeriod({ months: null, end: '2026-09-30' })).toBe('at Sep 30, 2026')
    expect(exposurePeriod({ months: 3, end: '2026-09-30' })).toBe('quarter to Sep 30, 2026')
    expect(exposurePeriod({ months: 9, end: '2026-09-30' })).toBe('9 months to Sep 30, 2026')
  })
})

// ---- the sheet -------------------------------------------------------------

const row = (over: Partial<PriceRowView>): PriceRowView => ({
  entity_key: 'model:x',
  source_id: 'anthropic-pricing',
  provider: 'anthropic',
  model_slug: 'claude-opus-5-5',
  tier: null,
  context_window: null,
  context_window_source: null,
  input_per_mtok: 4,
  cached_input_per_mtok: null,
  output_per_mtok: 20,
  effective_from: null,
  effective_until: null,
  notes: null,
  removed: false,
  delta: null,
  also_listed_by: [],
  revisions: 1,
  spark: null,
  source_url: 'https://platform.claude.com/docs/en/about-claude/pricing.md',
  fetched_at: AT,
  checked_at: null,
  ...over,
})

const cell = (over: Partial<MatrixCell>): MatrixCell => ({
  provider: 'anthropic',
  class: 'flagship',
  row: null,
  basis: null,
  basis_source_id: null,
  basis_current: null,
  basis_checked_at: null,
  basis_note: null,
  gap: null,
  priced: false,
  ...over,
})

const prices: Pick<PricesData, 'matrix'> = {
  matrix: {
    classes: [
      { id: 'flagship', label: 'Flagship', question: '' },
      { id: 'balanced', label: 'Balanced', question: '' },
      { id: 'economy', label: 'Economy', question: '' },
    ],
    providers: ['anthropic'],
    tier_note: 'Standard tier.',
    cells: [
      cell({ class: 'flagship', priced: true, row: row({}) }),
      cell({
        class: 'balanced',
        priced: true,
        row: row({ model_slug: 'claude-sonnet-5-5', input_per_mtok: 2, output_per_mtok: 10 }),
      }),
      cell({ class: 'economy', gap: 'The page names no economy model.' }),
    ],
  },
}

const revenue: RevenueData = {
  as_of: AT,
  computed_at: AT,
  rule: '',
  providers: [
    {
      provider: 'google',
      display: 'Google',
      disclosure: 'parent',
      filer: {
        ticker: 'GOOGL',
        cik: '0001652044',
        entity_name: 'Alphabet Inc.',
        relation: 'parent',
        segment: 'goog:GoogleCloudMember',
        segment_label: 'Google Cloud',
        tagged_by: 'sources.yaml',
        resolved_from: null,
        source_id: 'sec-googl',
        caveat: null,
      },
      periods: [
        {
          entity_key: 'rev:q3',
          start: '2026-07-01',
          end: '2026-09-30',
          days: 92,
          fy: 2026,
          fp: 'Q3',
          form: '10-Q',
          filed: '2026-10-29',
          accession_no: '0001652044-26-000084',
          filing_url: 'https://www.sec.gov/Archives/edgar/data/1652044/000165204426000084/',
          tag: 'Revenues',
          val: 30_709_000_000,
          frame: null,
          basis: 'xbrl',
          unaudited: false,
          source_url:
            'https://www.sec.gov/Archives/edgar/data/1652044/000165204426000084/goog-20260930_htm.xml',
          fetched_at: AT,
        },
      ],
      superseded: [],
      tags: [],
      sources: [],
    },
  ],
}

const rankings = {
  provenance: {
    source_url: 'https://openrouter.ai/api/v1/datasets/rankings-daily',
    fetched_at: AT,
  },
  meta: {
    as_of: AT,
    citation: 'Source: OpenRouter (openrouter.ai/rankings). Licensed under CC BY 4.0.',
    coverage: {
      days: 14,
      first_date: '2026-10-21',
      last_date: '2026-11-03',
      window: { from: '2026-10-28', to: '2026-11-03' },
      // A young feed: three days before the window, not seven.
      prior_window: { from: '2026-10-25', to: '2026-10-27' },
    },
  },
  shares: [
    {
      provider: 'anthropic',
      display: 'Anthropic',
      tokens: 1,
      share: 0.0624,
      prior_tokens: 1,
      prior_share: 0.0765,
      delta_pp: -1.41,
    },
  ],
} as unknown as RankingsData

const exposure: Pick<ExposureData, 'series' | 'gaps' | 'filers'> = {
  filers: [],
  gaps: [
    { id: 'googl-anthropic', group: 'anthropic', ticker: 'GOOGL', title: 'Not filed', reason: 'r' },
    { id: 'meta-rpo', group: 'rpo', ticker: 'META', title: 'No backlog', reason: 'r' },
  ],
  series: [
    {
      id: 'amzn-anthropic-shares',
      ticker: 'AMZN',
      filer: 'Amazon',
      group: 'anthropic',
      chart: 'x',
      label: 'Anthropic shares held',
      concept: '',
      dims: '',
      kind: 'balance',
      unit: 'shares',
      note: null,
      superseded: [],
      points: [
        {
          start: null,
          end: '2026-09-30',
          value: 164_000_000,
          derived: false,
          less: null,
          months: null,
          accession_no: '0001018724-26-000040',
          form: '10-Q',
          filed: '2026-10-30',
          filing_url: 'https://www.sec.gov/Archives/edgar/data/1018724/000101872426000040/',
          source_url:
            'https://www.sec.gov/Archives/edgar/data/1018724/000101872426000040/amzn-20260930_htm.xml',
          fetched_at: AT,
        },
      ],
    },
    {
      id: 'msft-capex',
      ticker: 'MSFT',
      filer: 'Microsoft',
      group: 'capex',
      chart: 'x',
      label: 'Capex',
      concept: '',
      dims: '',
      kind: 'flow',
      unit: 'USD',
      note: null,
      superseded: [],
      points: [],
    },
  ],
}

const alert = (i: number, severity: AlertView['severity'], url: string): AlertView => ({
  id: String(i).padStart(64, '0'),
  severity,
  headline: `Alert ${i}`,
  explanation: '',
  rule: 'agent-judge',
  created_at: `2026-11-0${9 - i}T00:00:00Z`,
  change_ids: [],
  changes: [
    {
      id: `c${i}`,
      entity_key: 'k',
      entity_type: 'model',
      provider: 'anthropic',
      change_type: 'added',
      detected_at: AT,
      summary: '',
      diff: [],
      source_url: url,
      fetched_at: AT,
    },
  ],
  missing_change_ids: [],
  source_url: url,
  fetched_at: AT,
})

describe('buildTearSheet', () => {
  const sheet = buildTearSheet('anthropic', {
    prices,
    rankings,
    exposure,
    alerts: [
      alert(1, 'critical', 'https://platform.claude.com/docs/en/about-claude/pricing.md'),
      alert(2, 'info', 'https://example.com/info'),
      ...[3, 4, 5, 6, 7, 8].map((i) => alert(i, 'notable', `https://example.com/${i}`)),
    ],
  })

  it('prices each class and states the gap where a class has no price', () => {
    expect(
      sheet.prices.map((p) => [
        p.label,
        p.input?.value ?? null,
        p.output?.value ?? null,
        p.gap?.title ?? null,
      ]),
    ).toEqual([
      ['Flagship', '$4.00', '$20.00', null],
      ['Balanced', '$2.00', '$10.00', null],
      // A class with no price has no price cells: the row states its gap once.
      ['Economy', null, null, 'Not disclosed'],
    ])
    expect(sheet.prices[2]).toMatchObject({ input: null, output: null })
    expect(sheet.prices[2]!.gap!.reason).toBe('The page names no economy model.')
  })

  it('cites a price to its newest read, not to when it last changed', () => {
    const read = '2026-11-07T12:00:00.000Z'
    expect(priceCitation(row({ checked_at: read }))).toEqual({
      source_url: 'https://platform.claude.com/docs/en/about-claude/pricing.md',
      fetched_at: read,
    })
    expect(priceCitation(row({})).fetched_at).toBe(AT)
  })

  it('numbers each source once, in the order the sheet cites it', () => {
    expect(sheet.prices[0]!.ref).toBe(1)
    expect(sheet.prices[1]!.ref).toBe(1)
    expect(sheet.exposure.lines[0]!.ref).toBe(2)
    expect(sheet.demand.ref).toBe(3)
    // The first alert read the pricing page, already source 1.
    expect(sheet.alerts[0]!.ref).toBe(1)
    expect(sheet.sources.map((s) => s.n)).toEqual(sheet.sources.map((_, i) => i + 1))
    expect(new Set(sheet.sources.map((s) => s.url)).size).toBe(sheet.sources.length)
  })

  it('keeps only the hyperscaler lines and gaps that name this lab', () => {
    expect(sheet.exposure.lines).toEqual([
      expect.objectContaining({
        label: 'Amazon: Anthropic shares held',
        period: 'at Sep 30, 2026',
        value: '164,000,000 shares',
      }),
    ])
    expect(sheet.exposure.gaps.map((g) => g.title)).toEqual(['Not filed'])
  })

  it('labels the demand share’s denominator and carries the upstream citation', () => {
    expect(sheet.demand.label).toBe('OpenRouter share of all tokens')
    expect(sheet.demand.value).toBe('6.2%')
    expect(sheet.demand.delta).toBe('−1.4 pp vs Oct 25, 2026 to Oct 27, 2026')
    expect(sheet.citations).toEqual([rankings.meta.citation])
  })

  it('lists the newest notable or critical alerts, never a minor change', () => {
    expect(sheet.alerts).toHaveLength(SHEET_ALERTS)
    expect(sheet.alerts.map((a) => a.severity)).not.toContain('info')
    expect(sheet.alerts[0]).toMatchObject({ date: 'Nov 7, 2026', severity: 'critical' })
  })

  it('states every missing axis instead of printing a zero', () => {
    // No revenue payload was read, so the sheet can't claim the lab files none.
    expect(sheet.revenue.gap).toEqual({ title: 'Not readable', reason: 'The figure didn’t load.' })
    const none = buildTearSheet('anthropic', {
      revenue: {
        ...revenue,
        providers: [
          {
            ...revenue.providers[0]!,
            provider: 'anthropic',
            display: 'Anthropic',
            disclosure: 'none',
            filer: null,
            periods: [],
          },
        ],
      },
    })
    expect(none.revenue.gap?.title).toBe('None filed')
    expect(sheet.hiring.value).toBeNull()
    expect(sheet.hiring.gap?.title).toBe('Not readable')
    expect(sheet.incidents.value).toBeNull()
    expect(sheet.thesis).toBeNull()
  })

  it('names a parent’s segment as the parent’s figure', () => {
    const google = buildTearSheet('google', { revenue })
    expect(google.revenue.scope).toBe(
      'Google Cloud segment, as Alphabet Inc. (GOOGL) reports it. It’s the parent’s figure.',
    )
    expect(google.revenue.lines).toEqual([
      expect.objectContaining({ period: 'quarter to Sep 30, 2026', value: '$30.7B', ref: 1 }),
    ])
    expect(google.sources[0]!.label).toBe('10-Q filed Oct 29, 2026')
  })

  it('builds for a lab with no data at all', () => {
    const empty = buildTearSheet('mistral', {})
    expect(empty.prices).toEqual([])
    expect(empty.sources).toEqual([])
    expect(empty.demand.gap?.title).toBe('Not readable')
    expect(empty.truth.gap?.title).toBe('Not disclosed')
    // Nothing loaded: a gap says so, and never that a filing or a source has nothing.
    expect(empty.listed.gap?.title).toBe('Not readable')
    expect(empty.revenue.gap?.title).toBe('Not readable')
    expect(
      buildTearSheet('mistral', { listed: { companies: [], computed_at: AT } }).listed.gap,
    ).toMatchObject({ title: 'None filed' })
  })
})

describe('tear sheet fundamentals', () => {
  const filing =
    'https://www.sec.gov/Archives/edgar/data/2130357/000162828026068676/anthropicpbc-sx1ax1.htm'
  const truth = {
    tolerance_pct: 5,
    tally: {
      periods: 1,
      reports: 30,
      missed: 0,
      median_abs_error_pct: 0.92,
      median_lead_days: 19,
      held: 0,
      restated: 4,
      open: 1,
      mismatched: 0,
      near: 3,
    },
    deals: { tally: { reports: 34, scored: 5, deals: 2, missed: 5 } },
    waiting: [{ reports: 6 }, { reports: 2 }],
    resolutions: [
      {
        lab: 'anthropic',
        filed: {
          source_url: filing,
          fetched_at: AT,
          start: '2026-07-01',
          end: '2026-09-30',
          label: 'Q3 2026',
          val: 5_400_000_000,
          form: 'S-1/A',
          first_filed: '2026-11-02',
        },
        reports: Array.from({ length: 30 }, () => ({})),
        median: 5_450_000_000,
        error_pct: 0.92,
      },
    ],
  } as unknown as GroundTruthData
  const listed = {
    computed_at: AT,
    companies: [
      {
        ticker: 'AMZN',
        company: 'Amazon',
        lab: null,
        labs: ['anthropic'],
        site_labs: [],
        ties: [{ source: 'graph', sells_to: [], funds: ['Anthropic'], figures: 3 }],
      },
    ],
  } as unknown as ListedData
  const sheet = buildTearSheet('anthropic', {
    truth: truthInput(truth),
    listed,
    siteUrl: 'https://frontierterm.com',
  })

  it('scores the press against each filed figure, cited to the filing', () => {
    expect(sheet.truth.lines).toEqual([
      {
        key: '2026-07-01:2026-09-30',
        period: 'Q3 2026',
        filed: '$5.40B',
        reports: 30,
        median: '$5.45B',
        error: '+0.9%',
        ref: 1,
      },
    ])
    expect(sheet.sources[0]).toMatchObject({ url: filing, label: 'S-1/A filed Nov 2, 2026' })
    expect(sheet.truth.summary).toEqual([
      '30 press reports stated Anthropic’s revenue for a named period before a filing printed it, across 1 filed figure.',
      'The median report was 0.9% off, and the first report came a median 19 days before the filing.',
      '3 reports named no period and came within 5% of a later figure. They aren’t scored.',
      // The lab page's own sentences (truth-lines.ts), so the two print the same counts.
      '34 press reports stated the size of a deal as fact. A later filing settles 5 reports of 2 deals, none within 5%.',
      '8 reports of revenue, valuation or funding wait for a filing that can check them.',
    ])
  })

  it('lists the companies tied to the lab, cited once to the listed table', () => {
    expect(sheet.listed.rows).toEqual([
      { ticker: 'AMZN', company: 'Amazon', group: 'Cloud and funder', ties: 'Funds Anthropic.' },
    ])
    expect(sheet.sources[sheet.listed.ref! - 1]).toMatchObject({
      url: 'https://frontierterm.com/dependencies#listed',
      fetched_at: AT,
    })
  })
})

describe('tear sheet pages', () => {
  it('gives every tracked lab a sheet, so a new lab gets one with no other change', () => {
    expect(LABS).toEqual([...PROVIDER_ORDER])
    expect(TEAR_SHEET_PAGES.map((p) => p.path)).toEqual(
      PROVIDER_ORDER.map((lab) => `/labs/${lab}/tear-sheet`),
    )
  })
})
