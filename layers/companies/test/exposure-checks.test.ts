import { describe, expect, it } from 'vitest'

import { capexHeadlineGaps } from '../shared/utils/exposure-checks'
import type { ExposureSeries, ExposureTicker } from '../shared/utils/terminal-exposure'

const quarter = (end: string, value: number) => ({ end, value, months: 3 })
const capex = (ticker: ExposureTicker, ends: string[]) =>
  ({
    id: `${ticker.toLowerCase()}-capex`,
    ticker,
    filer: ticker,
    points: ends.map((end) => quarter(end, 10)),
  }) as unknown as ExposureSeries
const filers = (...tickers: ExposureTicker[]) =>
  tickers.map((ticker) => ({ ticker })) as unknown as ExposureData['filers']

const ALL: ExposureTicker[] = ['MSFT', 'GOOGL', 'AMZN', 'META', 'ORCL']
const ends = (t: ExposureTicker) =>
  t === 'ORCL' ? ['2025-08-31', '2026-08-31'] : ['2025-09-30', '2026-09-30']

describe('capexHeadlineGaps', () => {
  it('passes when the newest quarter and the one a year before hold every filer', () => {
    const series = ALL.map((t) => capex(t, ends(t)))
    expect(capexHeadlineGaps({ filers: filers(...ALL), series })).toEqual([])
  })

  // The home card, 2026-12-09: four filers, where /exposure added five.
  it('flags a listed filer the headline adds up without', () => {
    const series = ALL.slice(0, 4).map((t) => capex(t, ends(t)))
    expect(capexHeadlineGaps({ filers: filers(...ALL), series })).toEqual([
      'quarter to 2026-09-30: adds up without ORCL',
      'quarter to 2025-09-30: adds up without ORCL',
    ])
  })

  it('flags a headline with no year before, and no quarter all filers share', () => {
    const one = ALL.map((t) => capex(t, ends(t).slice(1)))
    expect(capexHeadlineGaps({ filers: filers(...ALL), series: one })).toEqual([
      'quarter to 2026-09-30: no quarter a year before to measure the change on',
    ])
    const apart = [capex('MSFT', ['2026-09-30']), capex('GOOGL', ['2026-06-30'])]
    expect(capexHeadlineGaps({ filers: filers('MSFT', 'GOOGL'), series: apart })).toEqual([
      'no quarter holds all 2 filers',
    ])
  })
})
