import { describe, expect, it } from 'vitest'

import { EMPTY } from '#layers/core/shared/utils/empty-states'
import { callResult } from '../shared/utils/call-guidance'
import {
  STATEMENT_DASH,
  exposureChangeGap,
  exposureFigureGap,
  exposureTotalGap,
  statementCell,
} from '../shared/utils/companies-gaps'
import type { ExposureFigure } from '../shared/utils/exposure-summary'
import { exposureTotal } from '../shared/utils/exposure-summary'
import type { ExposurePoint } from '../shared/utils/terminal-exposure'
import type { StatementLineView } from '../shared/utils/terminal-prospectus'

// One resolver per absent figure on /exposure and in a registration statement (DESIGN.md ›
// Empty states and gaps).

const point = (value: number) => ({ value, end: '2026-09-30' }) as ExposurePoint
const figure = (value: number, prior: number | null): ExposureFigure => ({
  point: point(value),
  prior: prior === null ? null : point(prior),
})

describe('exposure figures', () => {
  it('states a filer that tags none, and gives its change the same gap', () => {
    expect(exposureFigureGap(figure(10, 8), 'backlog', 'Meta')).toBeNull()
    const none = exposureFigureGap(null, 'backlog', 'Meta')
    expect(none).toMatchObject({
      title: EMPTY.noneFiled,
      reason: 'The filer’s 10-Q and 10-K tag no backlog (remaining performance obligations).',
    })
    expect(exposureChangeGap(null, 'backlog', 'Meta')).toEqual(none)
  })

  it('states a figure with no year before, and keeps a flat year as a zero', () => {
    expect(exposureChangeGap(figure(10, 10), 'capex', 'Oracle')).toBeNull()
    expect(exposureChangeGap(figure(10, null), 'capex', 'Oracle')?.title).toBe(EMPTY.noneFiled)
  })

  it('never compares totals over different filers', () => {
    // Two filers, one with no year before: the sum stands, the change is a gap.
    const total = exposureTotal([figure(10, 8), figure(5, null), null])
    expect(total).toEqual({ value: 15, change: null })
    expect(exposureTotalGap(total, 'capex', 'value')).toBeNull()
    expect(exposureTotalGap(total, 'capex', 'change')?.title).toBe(EMPTY.noneFiled)
    expect(exposureTotalGap(null, 'backlog', 'value')?.reason).toMatch(/^No filer/)
  })
})

describe('statementCell', () => {
  const line: StatementLineView = {
    key: 'revenue',
    label: 'Revenue',
    unit: 'USD',
    values: [33_242_000_000, null, null],
    printed: [true, true, false],
  }
  const period = { form: 'S-1/A', filed: '2026-10-02' }

  it('prints a figure, keeps the statement’s own dash, and states a line a filing omits', () => {
    expect(statementCell(line, 0, period)).toEqual({ value: '33,242', gap: null })
    expect(statementCell(line, 1, period)).toEqual({ value: STATEMENT_DASH, gap: null })
    expect(statementCell(line, 2, period).gap).toMatchObject({
      title: EMPTY.notDisclosed,
      reason: 'The S-1/A that reports this period does not print this line.',
    })
    // A payload cached before `printed` existed renders as it did then.
    const cached = { ...line, printed: undefined } as unknown as StatementLineView
    expect(statementCell(cached, 2, period)).toEqual({ value: STATEMENT_DASH, gap: null })
  })
})

describe('callResult', () => {
  it('never prints a miss it was not given', () => {
    expect(callResult({ state: 'above', unit: 'USD', error_share: 0.04 })).toBe('4% above')
    expect(callResult({ state: 'below', unit: 'USD', error_share: null })).toBe('Below')
  })
})
