import { describe, expect, it } from 'vitest'

import {
  dealCoverageText,
  dealTallyText,
  dealUnsettledText,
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
  held: 0,
  median_abs_error_pct: 23.1,
}

describe('truth lines', () => {
  it('counts OpenAI’s deal reports one way, with every reason a report goes unscored', () => {
    expect(dealTallyText(tally, 5)).toBe(
      '933 press reports stated the size of a deal as fact. A later filing settles 24 reports of 1 deal, all within 5%. 898 state a figure no filing we read settles. 11 reports of 1 deal repeat a figure already filed.',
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
    expect(dealUnsettledText({ unsettled: 1646 })).toBe(
      '1,646 unsettled: no comparable filed figure',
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
