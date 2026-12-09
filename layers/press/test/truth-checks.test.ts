import { describe, expect, it } from 'vitest'

import { dealCountGaps, revenueScoreGaps, wideReportedRanges } from '../shared/utils/truth-checks'

type DealState = GroundTruthDeal['state']
const rows = (...states: DealState[]) =>
  states.map((state) => ({ state })) as unknown as GroundTruthDeal[]
const tally = (over: Partial<GroundTruthDealTally> = {}): GroundTruthDealTally => ({
  reports: 933,
  scored: 24,
  deals: 2,
  missed: 1,
  restated: 11,
  restated_deals: 3,
  open: 0,
  unsettled: 898,
  near: 0,
  held: 0,
  median_abs_error_pct: 0,
  ...over,
})
const scored = rows(...Array<DealState>(23).fill('matched'), 'missed')

describe('dealCountGaps', () => {
  // OpenAI, 2026-12-09: 898 unsettled, 909 not scored, 933 reports, on three pages.
  it('passes a tally whose parts add up and whose scored reports are all listed', () => {
    const reports = [...scored, ...rows('restated', 'unsettled', 'unsettled')]
    expect(dealCountGaps({ reports, tally: tally() })).toEqual([])
  })

  it('flags parts that do not add up to the reports', () => {
    expect(dealCountGaps({ reports: scored, tally: tally({ reports: 940 }) })).toEqual([
      '940 deal reports, but 24 scored + 898 unsettled + 11 restated + 0 near + 0 open = 933',
    ])
  })

  it('flags a list that disagrees with the tally over it', () => {
    const reports = [...scored.slice(1), ...rows('open')]
    expect(dealCountGaps({ reports, tally: tally() })).toEqual([
      'tally says 24 scored, the list holds 23',
      'tally says 0 open, the list holds 1',
    ])
  })
})

describe('revenueScoreGaps', () => {
  const report = (
    url: string,
    state: GroundTruthReport['state'],
    matched_by: GroundTruthReport['matched_by'],
  ) => ({ url, state, matched_by }) as GroundTruthReport
  const score = (reports: GroundTruthReport[], near: GroundTruthReport[], over = {}) =>
    ({
      resolutions: [{ reports }],
      near,
      tally: {
        reports: reports.length,
        missed: reports.filter((r) => r.state === 'missed').length,
        near: near.length,
        ...over,
      },
    }) as unknown as Parameters<typeof revenueScoreGaps>[0]

  it('passes a score of named periods with the near reports listed apart', () => {
    const named = [report('a', 'matched', 'stated'), report('b', 'missed', 'stated')]
    expect(revenueScoreGaps(score(named, [report('c', 'near', 'nearest')]))).toEqual([])
  })

  // /ground-truth before 2026-12-09: 33 of 35 scored reports named no period, and none could miss.
  it('flags a report the amount picked counted in the score', () => {
    const counted = [report('a', 'matched', 'stated'), report('b', 'matched', 'nearest')]
    expect(revenueScoreGaps(score(counted, []))).toEqual(['b is scored as matched by nearest'])
  })

  it('flags a tally that disagrees with the lists under it', () => {
    const named = [report('a', 'missed', 'stated')]
    expect(
      revenueScoreGaps(score(named, [report('c', 'near', 'nearest')], { missed: 0, near: 0 })),
    ).toEqual([
      'tally says 0 missed, the resolutions hold 1',
      'tally says 0 near, the list holds 1',
    ])
  })
})

const series = (low: number, median: number, high: number, outside = 0) => ({
  lab: 'anthropic' as const,
  metric: 'valuation' as const,
  currency: 'USD' as const,
  recent: null,
  quarters: [{ quarter: '2026-Q4', median, low, high, reports: 12, outside }],
})

describe('wideReportedRanges', () => {
  it('passes a range within four times of its median', () => {
    expect(wideReportedRanges([series(1e12, 1.5e12, 3e12, 1)], 4)).toEqual([])
  })

  // /revenue, 2026-12-09: Anthropic's valuation read $14.0B to $3.00T.
  it('flags a low end a misread headline set', () => {
    expect(wideReportedRanges([series(14e9, 1.5e12, 3e12)], 4)).toEqual([
      'anthropic valuation USD 2026-Q4: 14000000000 to 3000000000000 around a median of 1500000000000, 0 of 12 left out',
    ])
  })

  it('flags a range that does not hold its median', () => {
    expect(wideReportedRanges([series(2e12, 1.5e12, 3e12)], 4)).toHaveLength(1)
  })
})
