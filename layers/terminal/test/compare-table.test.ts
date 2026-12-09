import { describe, expect, it } from 'vitest'

import { COMPARE_GROUPS, compareRows, splitUncovered } from '../app/utils/compare-table'
import type { CompareInputs } from '../app/utils/compare-table'
import { rampChange } from '#layers/adoption/shared/utils/adoption-views'

const fetched_at = '2026-12-07T12:00:00.000Z'
const src = (host: string) => ({ source_url: `https://${host}/`, fetched_at })

const flagship = (provider: string, input: number, output: number) => ({
  provider,
  class: 'flagship',
  priced: true,
  gap: null,
  row: {
    model_slug: `${provider}-flagship`,
    input_per_mtok: input,
    output_per_mtok: output,
    ...src(`${provider}.com`),
    checked_at: null,
  },
})

const hiringProvider = (provider: string, now: number, departments: number) => ({
  provider,
  display: provider,
  feed: 'ok',
  reason: null,
  caveat: null,
  dates: ['2026-12-06', '2026-12-07'],
  total: [now, now],
  departments: [],
  clusters: [
    {
      id: 'infra',
      label: 'Physical infrastructure',
      departments: Array.from({ length: departments }, () => ({})),
      series: [3, 3],
      now: departments ? 3 : 0,
      then: null,
      then_at: null,
    },
  ],
  compare: null,
  sources: [src(`jobs.${provider}.com`)],
})

function inputs(over: Partial<CompareInputs> = {}): CompareInputs {
  return {
    prices: { matrix: { cells: [flagship('openai', 5, 20), flagship('anthropic', 5, 25)] } },
    hiring: {
      window_days: 30,
      providers: [hiringProvider('openai', 400, 0), hiringProvider('anthropic', 300, 2)],
    },
    listed: [null, null],
    truth: [null, null],
    capability: null,
    power: null,
    ramp: null,
    probes: {
      window_days: 7,
      labs: [
        { lab: 'openai', status: 'not_probed', gap: 'No endpoint.' },
        { lab: 'anthropic', status: 'not_probed', gap: 'No endpoint.' },
      ],
    },
    ...over,
  } as never
}

const fmt = { usd: (n: number) => `$${n}`, day: (d: string) => d.slice(0, 10) }
const rowsOf = (i = inputs()) => compareRows(['openai', 'anthropic'], i, fmt)
const byId = (id: string, i?: CompareInputs) => rowsOf(i).find((r) => r.id === id)!

describe('compareRows', () => {
  it('runs in the lab hub’s group order', () => {
    const order = COMPARE_GROUPS.map((g) => g.id)
    const groups = rowsOf().map((r) => order.indexOf(r.group))
    expect(groups).toEqual([...groups].sort((x, y) => x - y))
  })

  it('marks the cheaper flagship only when it is no dearer on either side', () => {
    expect(byId('prices').lead).toEqual({ index: 0, word: 'cheaper' })
    const mixed = inputs({
      prices: {
        matrix: { cells: [flagship('openai', 3, 30), flagship('anthropic', 5, 25)] },
      },
    } as never)
    expect(byId('prices', mixed).lead).toBeNull()
  })

  it('prints small Ramp shares to two decimals, and ranks only on what it prints', () => {
    const ramp = (openai: number, anthropic: number) =>
      inputs({
        ramp: {
          months: ['2026-10'],
          series: [
            { key: 'openai', label: 'OpenAI', lab: 'openai', values: [openai] },
            { key: 'anthropic', label: 'Anthropic', lab: 'anthropic', values: [anthropic] },
          ],
          source: src('ramp.com'),
        },
      } as never)
    // Mistral 0.1838% against DeepSeek 0.1971% on 2026-12-09, once "0.2% / 0.2% higher".
    const apart = byId('ramp', ramp(0.1838, 0.1971))
    expect(apart.cells.map((c) => c.value)).toEqual(['0.18%', '0.20%'])
    expect(apart.lead).toEqual({ index: 1, word: 'higher' })
    const alike = byId('ramp', ramp(44.81, 44.78))
    expect(alike.cells.map((c) => c.value)).toEqual(['44.8%', '44.8%'])
    expect(alike.lead).toBeNull()
    expect(rampChange(0.1838, 0.1403)).toBe('+0.04 pp')
    expect(rampChange(44.78, 40.2)).toBe('+4.6 pp')
  })

  it('reads an unlabeled infrastructure board as not disclosed, never zero, and ranks nothing', () => {
    const row = byId('infrastructure')
    expect(row.cells[0].gap?.title).toBe('Not disclosed')
    expect(row.cells[1].value).toBe('3')
    expect(row.lead).toBeNull()
  })

  it('states a gap, not a zero, before a lab files', () => {
    const row = byId('truth')
    expect(row.cells.every((c) => c.gap !== null && c.value === null)).toBe(true)
  })

  it('says none filed for a lab that files no revenue, and counts deal sizes apart', () => {
    const truth = (scored: number, missed: number) =>
      ({
        tally: { reports: 0, periods: 0, median_abs_error_pct: null },
        deals: { reports: 77, scored, deals: scored ? 3 : 0, missed },
        tolerance_pct: 5,
        filed: null,
      }) as never
    const i = inputs({ truth: [truth(77, 51), truth(0, 0)] } as never)
    expect(byId('truth', i).cells[0].gap?.title).toBe('None filed')
    const deals = byId('deals', i)
    expect(deals.label).toBe('Deal sizes within 5% of a filing')
    expect(deals.cells[0].value).toBe('26 of 77')
    expect(deals.cells[0].sub).toBe(
      'reports of 3 deals scored against a later filing. 77 deal reports, all scored',
    )
    expect(deals.cells[1].gap?.title).toBe('None filed')
  })

  it('leads capability with the newest model, as the lab page does', () => {
    const row = (lab: string, model: string, eci: number) => ({
      lab,
      model,
      eci,
      released: '2026-11-17',
      position: 'behind',
      frontier: null,
    })
    const i = inputs({
      capability: {
        source: src('epoch.ai'),
        labs: [
          {
            lab: 'openai',
            newest: row('openai', 'GPT-6.2 Astra', 171.4),
            best: row('openai', 'GPT-6.2 Astra', 171.4),
          },
          {
            lab: 'anthropic',
            newest: row('anthropic', 'Claude 6', 160),
            best: row('anthropic', 'Claude 5', 165),
          },
        ],
      },
    } as never)
    const cap = byId('capability', i)
    expect(cap.label).toBe('Newest model, Epoch Capabilities Index')
    expect(cap.cells.map((c) => c.value)).toEqual(['171.4', '160.0'])
    expect(cap.cells[0].sub).toBe('GPT-6.2 Astra, released Nov 17, 2026.')
    expect(cap.lead).toEqual({ index: 0, word: 'higher' })
  })

  it('carries each cell’s source and the day it was read', () => {
    const cell = byId('prices').cells[0]
    expect(cell.source?.source_url).toBe('https://openai.com/')
    expect(cell.asOf).toBe(fetched_at)
  })
})

describe('splitUncovered', () => {
  const gapRow = (id: string, x: string, y: string, rx = 'why', ry = 'why') =>
    ({
      id,
      group: 'revenue',
      label: id,
      lead: null,
      cells: [{ gap: { title: x, reason: rx } }, { gap: { title: y, reason: ry } }],
    }) as never

  it('folds a row both labs state the same gap on into one line per label', () => {
    const { shown, uncovered, folded } = splitUncovered(
      [
        gapRow('revenue', 'None filed', 'None filed'),
        gapRow('deals', 'None filed', 'None filed', 'a', 'b'),
        gapRow('prices', 'Not disclosed', 'Not disclosed'),
        gapRow('probes', 'Not covered', 'Not covered'),
        gapRow('demand', 'Not disclosed', 'Not readable'),
      ],
      ['Mistral', 'DeepSeek'],
    )
    expect(shown.map((r) => r.id)).toEqual(['demand'])
    expect(uncovered.map((u) => u.label)).toEqual(['latency probes'])
    expect(folded).toEqual([
      {
        title: 'None filed',
        items: [
          { label: 'SEC revenue', reason: 'why' },
          { label: 'deal reports scored', reason: 'Mistral: a DeepSeek: b' },
        ],
      },
      { title: 'Not disclosed', items: [{ label: 'flagship price', reason: 'why' }] },
    ])
  })

  it('hides a row neither lab is covered on and names it once', () => {
    const { shown, uncovered } = splitUncovered(rowsOf(), ['OpenAI', 'Anthropic'])
    expect(shown.some((r) => r.id === 'probes')).toBe(false)
    expect(uncovered.map((u) => u.label)).toContain('latency probes')
  })

  it('keeps a row one lab is covered on', () => {
    const one = inputs({
      probes: {
        window_days: 7,
        labs: [
          { lab: 'openai', status: 'not_probed', gap: 'No endpoint.' },
          {
            lab: 'anthropic',
            status: 'probed',
            gap: null,
            other_series: [],
            days: [
              {
                complete: true,
                day: '2026-12-07',
                model: 'anthropic/claude',
                ...src('openrouter.ai'),
              },
            ],
            window: {
              days: 7,
              probes: 167,
              rate_limited: 0,
              failed: 0,
              strained_share: 0,
              peak_tps: 45,
              offpeak_tps: 50,
              peak_to_offpeak: 0.9,
            },
          },
        ],
        placement: { label: 'Virginia' },
      },
    } as never)
    const { shown } = splitUncovered(rowsOf(one), ['OpenAI', 'Anthropic'])
    const probes = shown.find((r) => r.id === 'probes')!
    expect(probes.cells[1].value).toBe('0 of 167')
    expect(probes.cells[1].sub).toBe('Working hours −10% vs night: 45 vs 50 tok/s.')
    expect(probes.cells[1].source?.source_url).toBe('https://openrouter.ai/')
    expect(probes.lead).toBeNull()
  })
})
