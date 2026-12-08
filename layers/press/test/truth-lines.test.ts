import { describe, expect, it } from 'vitest'

import { dealTallyText, waitingReports, waitingText } from '../shared/utils/truth-lines'

const tally = {
  reports: 933,
  scored: 77,
  missed: 51,
  restated: 11,
  open: 0,
  unsettled: 845,
  held: 0,
  median_abs_error_pct: 23.1,
}

describe('truth lines', () => {
  it('counts OpenAI’s deal reports one way, with every reason a report goes unscored', () => {
    expect(dealTallyText(tally, 5)).toBe(
      '933 press reports stated the size of a deal as fact. 77 could be checked against a figure filed later, and 26 were within 5%. 845 state a figure no filing we read settles. 11 repeat a figure already filed.',
    )
    expect(dealTallyText({ ...tally, reports: 0 }, 5)).toBe(
      'No press report of a deal’s size has been labeled yet.',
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
