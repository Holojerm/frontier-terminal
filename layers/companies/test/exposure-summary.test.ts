import { describe, expect, it } from 'vitest'

import {
  calendarQuarterEnd,
  capexHeadline,
  exposureSummary,
  exposureTotal,
  newestWithPrior,
  yearChange,
} from '../shared/utils/exposure-summary'
import { overtaken } from '../shared/utils/terminal-exposure'
import type { ExposurePoint, ExposureSeries } from '../shared/utils/terminal-exposure'

const point = (end: string, value: number, months: number | null = 3): ExposurePoint => ({
  accession_no: `a-${end}`,
  form: '10-Q',
  filed: end,
  filing_url: 'https://www.sec.gov/',
  source_url: 'https://data.sec.gov/',
  fetched_at: '2026-11-01T00:00:00Z',
  start: months === null ? null : '2026-01-01',
  end,
  value,
  derived: false,
  less: null,
  months,
})

const series = (id: string, points: ExposurePoint[]): ExposureSeries => ({
  id,
  ticker: id.startsWith('msft') ? 'MSFT' : id.startsWith('meta') ? 'META' : 'ORCL',
  filer: id.startsWith('msft') ? 'Microsoft' : id.startsWith('meta') ? 'Meta' : 'Oracle',
  group: id.endsWith('capex') ? 'capex' : 'rpo',
  chart: id,
  label: id,
  concept: 'us-gaap:X',
  dims: '',
  kind: id.endsWith('capex') ? 'flow' : 'balance',
  unit: 'USD',
  note: null,
  points,
  superseded: [],
})

describe('exposure summary', () => {
  it('pairs the newest quarter with the one a year before, skipping longer periods', () => {
    const f = newestWithPrior(
      series('msft-capex', [
        point('2025-09-30', 20),
        point('2026-06-30', 60, 12),
        point('2026-09-30', 30),
      ]),
    )
    expect(f!.point.end).toBe('2026-09-30')
    expect(f!.prior!.end).toBe('2025-09-30')
    expect(yearChange(f)).toBeCloseTo(0.5)
  })

  it('reads the filer’s total lines in the order given, with no backlog where none is tagged', () => {
    const rows = exposureSummary(
      [
        series('meta-capex', [point('2026-09-30', 10)]),
        series('msft-capex', [point('2026-09-30', 30)]),
        series('msft-rpo', [point('2026-09-30', 600, null)]),
        series('msft-rpo-commercial', [point('2026-09-30', 590, null)]),
      ],
      ['MSFT', 'GOOGL', 'META'],
    )
    expect(rows.map((r) => r.ticker)).toEqual(['MSFT', 'META'])
    expect(rows[0]!.rpo!.point.value).toBe(600)
    expect(rows[1]!.rpo).toBeNull()
  })

  it('adds the filers up and gives a change only when every filer has a year before', () => {
    const a = { point: point('2026-09-30', 30), prior: point('2025-09-30', 20) }
    const b = { point: point('2026-08-31', 10), prior: point('2025-08-31', 5) }
    expect(exposureTotal([a, b, null])).toEqual({ value: 40, change: 40 / 25 - 1 })
    expect(exposureTotal([a, { point: point('2026-09-30', 1), prior: null }])!.change).toBeNull()
    expect(exposureTotal([null])).toBeNull()
  })

  it('puts each fiscal quarter in the calendar quarter it ends in', () => {
    expect(calendarQuarterEnd('2026-08-31')).toBe('2026-09-30')
    expect(calendarQuarterEnd('2026-11-30')).toBe('2026-12-31')
    expect(calendarQuarterEnd('2026-02-28')).toBe('2026-03-31')
    expect(calendarQuarterEnd('2026-06-30')).toBe('2026-06-30')
  })

  it('sums capex for the newest calendar quarter every filer has filed, Oracle included', () => {
    const h = capexHeadline(
      [
        series('msft-capex', [point('2025-09-30', 20), point('2026-09-30', 39.4)]),
        series('meta-capex', [point('2025-09-30', 10), point('2026-09-30', 33.9)]),
        series('orcl-capex', [
          point('2025-08-31', 8.5),
          point('2026-08-31', 28.5),
          point('2026-11-30', 30),
        ]),
      ],
      ['MSFT', 'META', 'ORCL'],
    )!
    expect(h.quarter.end).toBe('2026-09-30')
    expect(h.quarter.filers.map((f) => f.ticker)).toEqual(['MSFT', 'META', 'ORCL'])
    expect(h.quarter.value).toBeCloseTo(101.8, 6)
    expect(h.prior!.value).toBeCloseTo(38.5, 6)
    expect(h.change).toBeCloseTo(101.8 / 38.5 - 1, 6)
  })
})

describe('overtaken', () => {
  const stake = (id: string, end: string, value: number, dims: string, ticker = 'MSFT') =>
    ({
      ...series(id, [point(end, value, null)]),
      ticker,
      group: 'openai',
      concept: 'us-gaap:EquityMethodInvestmentOwnershipPercentage',
      dims,
      unit: 'pure',
    }) as ExposureSeries

  it('drops a subsequent-event figure once the same line is filed for a newer date', () => {
    // Microsoft: 27% at Oct 28, 2025 (after its Sep 30, 2025 period) beside 24% at Sep 30, 2026.
    const after = stake('msft-openai-after', '2025-10-28', 0.27, 'srt:SubsequentEventMember')
    const newer = stake('msft-openai', '2026-09-30', 0.24, '')
    expect(overtaken(after, [after, newer])).toBe(true)
    expect(overtaken(newer, [after, newer])).toBe(false)
  })

  it('keeps it while it is the newest date, or when only another filer states the line', () => {
    const after = stake('msft-openai-after', '2025-10-28', 0.27, 'srt:SubsequentEventMember')
    expect(overtaken(after, [after, stake('msft-openai', '2025-09-30', 0.32, '')])).toBe(false)
    expect(overtaken(after, [after, stake('amzn-openai', '2026-09-30', 0.1, '', 'AMZN')])).toBe(
      false,
    )
  })
})
