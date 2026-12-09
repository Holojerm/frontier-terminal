import { describe, expect, it } from 'vitest'

import {
  creditFigure,
  demandFigure,
  exposureFigure,
  gpuFigure,
  hiringFigure,
  listedFigure,
  pricesFigure,
  releasesFigure,
  revenueFigure,
  thesisFigure,
  truthFigure,
  utilizationFigure,
  withPriceRead,
} from '../app/utils/home-fundamentals'
import type { ReleasesData } from '#layers/models/shared/types/releases'

const AT = '2026-11-19T12:00:00.000Z'
const src = (host: string, fetched_at = AT) => ({ source_url: `https://${host}/`, fetched_at })

describe('home fundamentals', () => {
  it('scores the press against the newest filing, or states the gap', () => {
    const tally = { periods: 3, reports: 35, median_abs_error_pct: 0.92 }
    const truth = {
      tally,
      resolutions: [{ lab: 'anthropic', filed: { ...src('www.sec.gov'), form: 'S-1/A' } }],
    } as unknown as GroundTruthData
    const f = truthFigure(truth)
    expect(f.value).toBe('0.9%')
    expect(f.sub).toBe('Median error of 35 reports against 3 filed figures')
    expect(f.source).toEqual({ ...src('www.sec.gov'), label: 'Anthropic S-1/A' })

    const none = truthFigure({
      tally: { ...tally, reports: 0, median_abs_error_pct: null },
      resolutions: [],
    } as unknown as GroundTruthData)
    expect(none.value).toBeNull()
    expect(none.gap?.title).toBe('None filed')
  })

  it('counts the listed companies tied to a lab', () => {
    const listed = {
      counts: { companies: 45, lab_tied: 26 },
      computed_at: AT,
    } as unknown as ListedData
    // The same count /dependencies prints in its listed-companies note.
    expect(listedFigure(listed).value).toBe('26 of 45')
    expect(listedFigure(listed).sources).toMatchObject({ count: 45, newest: AT })
  })

  it('credits every provider page behind the H100 median, with the newest read', () => {
    const gpu = {
      medians: [
        {
          gpu: 'H100',
          median: 4.74,
          providers: [src('a.example', '2026-11-19T10:00:00Z'), src('b.example')],
        },
      ],
      history: { gpus: [{ gpu: 'H100', median: [4.9, null, 4.74] }] },
    } as unknown as GpuPricesData
    const f = gpuFigure(gpu)
    expect(f.value).toBe('$4.74')
    expect(f.spark).toEqual([4.9, null, 4.74])
    expect(f.source).toBeNull()
    expect(f.sources).toEqual({
      count: 2,
      noun: ['provider page', 'provider pages'],
      newest: AT,
      to: '/compute#gpu',
    })
  })

  it('reads the first utilization figure /compute shows', () => {
    const base = {
      spot: {
        providers: [{ ...src('coreweave.com'), gpu: 'H100' }],
        providers_needed: 4,
        combined: [{ gpu: 'H100', providers: 1, ratio: null }],
      },
      implied: null,
      coreweave: null,
      demand_shape: { ratio: 0.56, days: 30, source: src('openrouter.ai') },
    } as unknown as UtilizationData
    // The demand shape is drawn inside the implied-load panel, so it needs that panel.
    expect(utilizationFigure(base).gap?.reason).toBe(
      'Only 1 of the 4 providers we need print a spot price.',
    )
    const implied = { ...base, implied: {} } as unknown as UtilizationData
    expect(utilizationFigure(implied).value).toBe('56%')
    expect(utilizationFigure(implied).to).toBe('/compute#implied-load')

    const spot = {
      ...implied,
      spot: {
        ...base.spot,
        combined: [{ gpu: 'H100', providers: 4, ratio: { low: 0.4, high: 0.42 } }],
      },
    } as unknown as UtilizationData
    expect(utilizationFigure(spot).value).toBe('40%–42%')
    expect(utilizationFigure(spot).source?.source_url).toBe('https://coreweave.com/')
  })

  it('picks the claim whose status changed last', () => {
    const claim = (n: number, status_since: string | null, extra = {}) => ({
      n,
      status: 'holding',
      status_since,
      latest: src('ramp.com'),
      verdicts: [],
      ...extra,
    })
    const theses = {
      theses: [
        { id: 'compute', title: 'Compute', claims: [claim(1, '2026-11-05T00:00:00Z')] },
        {
          id: 'anthropic',
          title: 'Anthropic',
          claims: [
            claim(4, null),
            claim(5, '2026-11-13T18:23:18Z', {
              status: 'weakening',
              latest: null,
              verdicts: [src('status.anthropic.com')],
            }),
          ],
        },
      ],
    } as unknown as ThesesData
    const f = thesisFigure(theses)
    expect(f.value).toBe('Weakening')
    expect(f.to).toBe('/theses/anthropic#claim-5')
    expect(f.sub).toBe('Anthropic thesis, claim 5, since Nov 13, 2026')
    expect(f.source?.source_url).toBe('https://status.anthropic.com/')
  })

  it('names the largest lab share, never OpenRouter’s vendorless row', () => {
    const share = (provider: string, s: number, delta_pp: number | null = null) => ({
      provider,
      display: provider,
      share: s,
      delta_pp,
    })
    const rankings = {
      shares: [share('other', 0.5), share('openai', 0.2, 1.24), share('deepseek', 0.15)],
      series: [
        { date: '2026-11-18', tokens: { openai: 1 }, total: 4 },
        { date: '2026-11-19', tokens: { openai: 2 }, total: 0 },
      ],
      provenance: src('openrouter.ai'),
    } as unknown as RankingsData
    const f = demandFigure(rankings)
    expect(f.value).toBe('20%')
    expect(f.sub).toBe('openai')
    expect(f.delta).toBe('+1.2 pp on the week before')
    expect(f.spark).toEqual([0.25, null])
  })

  it('reads revenue a lab filed itself, never a parent’s', () => {
    const period = (filed: string, val: number) => ({
      ...src('www.sec.gov'),
      filed,
      val,
      days: 273,
      end: '2026-09-30',
      form: 'S-1/A',
    })
    const parentOnly = {
      providers: [
        {
          provider: 'xai',
          display: 'xAI',
          disclosure: 'parent',
          periods: [period('2026-11-20', 9e9)],
        },
      ],
    } as unknown as RevenueData
    expect(revenueFigure(parentOnly).gap?.reason).toBe(
      'No lab files revenue for itself yet. 1 lab report inside a public parent.',
    )
    const issuer = {
      providers: [
        ...parentOnly.providers,
        {
          provider: 'anthropic',
          display: 'Anthropic',
          disclosure: 'issuer',
          periods: [period('2026-11-19', 33.2e9)],
        },
      ],
    } as unknown as RevenueData
    const f = revenueFigure(issuer)
    expect(f.value).toBe('$33.2B')
    expect(f.sub).toBe('Anthropic, the nine months to Sep 30, 2026')
  })

  it('sums open roles over the days every board covers', () => {
    const board = (dates: string[], total: number[], change: number) => ({
      feed: 'ok',
      dates,
      total,
      sources: [{ ...src('jobs.example'), source_id: 'x', label: 'x' }],
      compare: { days: 30, total_then: 100, total_now: 100 + change },
    })
    const history = {
      providers: [
        board(['2026-11-17', '2026-11-18', '2026-11-19'], [10, 11, 12], -5),
        board(['2026-11-18', '2026-11-19'], [20, 22], 3),
      ],
    } as unknown as HiringHistoryData
    const f = hiringFigure(history)
    expect(f.value).toBe('34')
    expect(f.delta).toBe('−2 in 30d')
    expect(f.spark).toEqual([31, 34])
  })

  it('sums capex by the /exposure rule: Oracle’s quarter to Aug 31 counts with the rest’s to Sep 30', () => {
    const series = (ticker: string, filer: string, points: [string, number][]) => ({
      id: `${ticker.toLowerCase()}-capex`,
      ticker,
      filer,
      group: 'capex',
      points: points.map(([end, value]) => ({ ...src('data.sec.gov'), end, value, months: 3 })),
    })
    const exposure = {
      series: [
        series('MSFT', 'Microsoft', [
          ['2025-09-30', 10e9],
          ['2026-09-30', 20e9],
        ]),
        series('META', 'Meta', [
          ['2025-09-30', 10e9],
          ['2026-09-30', 10e9],
        ]),
        series('ORCL', 'Oracle', [
          ['2025-08-31', 5e9],
          ['2026-08-31', 10e9],
          // Oracle's next quarter is filed weeks before the others': it waits for them.
          ['2026-11-30', 12e9],
        ]),
        { ...series('MSFT', 'Microsoft', [['2026-09-30', 99e9]]), id: 'msft-finance-leases' },
      ],
    } as unknown as ExposureData
    const f = exposureFigure(exposure)
    expect(f.value).toBe('$40.0B')
    expect(f.sub).toBe(
      'Microsoft, Meta and Oracle, the quarter to Sep 30, 2026 (Oracle’s to Aug 31, 2026)',
    )
    expect(f.delta).toBe('+60.0% on a year before')
    expect(f.spark).toEqual([25e9, 40e9])
  })

  it('reads the newest deal with a spread, or states the gap', () => {
    const deal = (offering_id: string, trade_date: string, spread_5y: number | null) => ({
      ...src('www.sec.gov'),
      offering_id,
      trade_date,
      spread_5y,
      spread_10y: 120,
      form: 'FWP',
    })
    const credit = {
      issuers: [
        {
          name: 'Oracle',
          latest_priced: 'a',
          change_5y: 16,
          change_10y: null,
          deals: [deal('a', '2026-11-01', 160)],
        },
        {
          name: 'Meta',
          latest_priced: 'b',
          change_5y: null,
          change_10y: -4,
          deals: [deal('b', '2026-12-01', null)],
        },
      ],
    } as unknown as CreditData
    const f = creditFigure(credit)
    expect(f.value).toBe('120 bp')
    expect(f.sub).toBe('Meta, 10-year over Treasuries, priced Dec 1, 2026')
    expect(f.delta).toBe('−4 bp on its deal before')
    expect(creditFigure({ issuers: [] } as unknown as CreditData).gap).not.toBeNull()
  })

  it('counts the models /releases lists, not their SKUs, credited to every lab’s pages', () => {
    const row = (provider: string, model_slug: string, first_seen_at: string, fetched_at = AT) => ({
      provider,
      model_slug,
      tier: 'standard',
      first_seen_at,
      input_per_mtok: 1,
      output_per_mtok: 2,
      ...src(`${provider}.example`, fetched_at),
    })
    const releases = {
      as_of: AT,
      log_from: '2026-08-25T12:00:00Z',
      rows: [
        row('openai', 'gpt-7', '2026-11-18T00:00:00Z'),
        { ...row('openai', 'gpt-7', '2026-11-18T00:00:00Z'), tier: 'batch' },
        row('anthropic', 'claude-7', '2026-11-10T00:00:00Z', '2026-11-19T10:00:00Z'),
      ],
    } as unknown as ReleasesData
    const f = releasesFigure(releases)
    expect(f.label).toBe('New models')
    expect(f.value).toBe('2')
    expect(f.sub).toMatch(/^First listed since Aug 25, 2026\. Newest: OpenAI gpt-7,/)
    expect(f.sources).toMatchObject({ count: 2, newest: AT })
  })

  it('dates the price cards by the newest read, not the newest price change', () => {
    // Production on 2026-12-09: Meta's price last changed at 19:00 and every page was read since.
    const price = (provider: string, fetched_at: string, checked_at: string) => ({
      provider,
      removed: false,
      checked_at,
      ...src(`${provider}.example`, fetched_at),
    })
    const prices = {
      counts: { priced: 411, removed: 35 },
      rows: [
        price('meta', '2026-12-08T19:00:00Z', '2026-12-09T00:50:00Z'),
        price('anthropic', '2026-11-30T08:00:00Z', '2026-12-09T00:58:00Z'),
      ],
    } as unknown as PricesData
    const p = pricesFigure(prices)
    expect(p.sources).toMatchObject({ count: 2, newest: '2026-12-09T00:58:00Z' })
    const releases = withPriceRead(
      { ...p, sources: { ...p.sources!, newest: '2026-12-08T19:00:00Z' } },
      p,
    )
    expect(releases?.sources?.newest).toBe('2026-12-09T00:58:00Z')
  })
})
