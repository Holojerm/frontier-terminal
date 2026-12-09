import { describe, expect, it } from 'vitest'

import {
  dealCoverageText,
  dealReportsText,
  dealSplit,
  dealTallyText,
  dealUnscoredText,
  dealUnscoredToggle,
  waitingReports,
  waitingText,
} from '../shared/utils/truth-lines'

// OpenAI's deal reports on 2026-12-08, scored as this change scores them.
const tally = {
  reports: 933,
  scored: 24,
  deals: 1,
  missed: 0,
  restated: 11,
  restated_deals: 1,
  open: 0,
  unsettled: 898,
  near: 0,
  held: 0,
  median_abs_error_pct: 23.1,
}

describe('truth lines', () => {
  it('counts OpenAI’s deal reports one way, with every reason a report goes unscored', () => {
    expect(dealTallyText(tally, 5)).toBe(
      '933 press reports stated the size of a deal as fact. A later filing settles 24 reports of 1 deal, all within 5%. 909 not scored: 898 unsettled, 11 repeat a filed figure (1 deal).',
    )
    expect(dealTallyText({ ...tally, reports: 0 }, 5)).toBe(
      'No press report of a deal’s size has been labeled yet.',
    )
  })

  it('says how many reports and deals the deal score rests on', () => {
    expect(dealCoverageText(tally, 5)).toBe('24 reports of 1 deal, all within 5%')
    expect(dealCoverageText({ scored: 49, deals: 2, missed: 3 }, 5)).toBe(
      '49 reports of 2 deals, 46 within 5%',
    )
    expect(dealCoverageText({ scored: 1, deals: 1, missed: 1 }, 5)).toBe(
      '1 report of 1 deal, not within 5%',
    )
    expect(dealCoverageText({ scored: 3, deals: 1, missed: 3 }, 5)).toBe(
      '3 reports of 1 deal, none within 5%',
    )
    expect(dealCoverageText({ ...tally, scored: 0 }, 5)).toBeNull()
  })

  it('splits every deal report one way, so tile, toggle, compare and sheet add up the same', () => {
    // /ground-truth on 2026-12-09: 1,719 reports, 49 scored, 1,646 unsettled, 24 restated.
    const all = {
      ...tally,
      reports: 1719,
      scored: 49,
      unsettled: 1646,
      restated: 24,
      restated_deals: 3,
    }
    const t = dealSplit(all)
    expect(t.scored + t.unscored).toBe(t.reports)
    expect(dealUnscoredText(all)).toBe(
      '1,670 not scored: 1,646 unsettled, 24 repeat a filed figure (3 deals)',
    )
    expect(dealUnscoredToggle(all)).toBe('Show the 1,670 deal reports not scored')
    expect(dealReportsText(tally)).toBe(
      '933 deal reports: 24 scored, 898 unsettled, 11 repeat a filed figure (1 deal)',
    )
    expect(dealUnscoredText({ ...tally, restated: 0, reports: 922 })).toBe(
      '898 unsettled: no comparable filed figure',
    )
    // Matched by amount alone: counted with the unscored, never in the score.
    const near = { ...tally, near: 3, reports: 936 }
    expect(dealSplit(near).unscored).toBe(912)
    expect(dealReportsText(near)).toBe(
      '936 deal reports: 24 scored, 898 unsettled, 11 repeat a filed figure (1 deal), 3 matched by amount alone',
    )
    expect(dealUnscoredText({ ...tally, open: 2, reports: 935 })).toBe(
      '911 not scored: 898 unsettled, 11 repeat a filed figure (1 deal), 2 wait for a filing',
    )
  })

  it('says the waiting reports are revenue, valuation or funding, not deals', () => {
    const n = waitingReports([{ reports: 71 }, { reports: 137 }, { reports: 766 }])
    expect(n).toBe(974)
    expect(waitingText(n)).toBe(
      '974 reports of revenue, valuation or funding wait for a filing that can check them.',
    )
    expect(waitingText(1)).toBe(
      '1 report of revenue, valuation or funding waits for a filing that can check it.',
    )
    expect(waitingText(0)).toBe('No reported figure is waiting.')
  })
})
