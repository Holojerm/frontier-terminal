import { describe, expect, it } from 'vitest'

import { emptyPayCells } from '../shared/utils/pay-checks'

const cell = (over: Partial<PayCell> = {}): PayCell => ({
  key: 'research',
  label: 'Research',
  median: 397_500,
  p25: 283_500,
  p75: 440_000,
  n: 58,
  departments: ['Research'],
  previous: { date: '2026-12-02', median: 406_500 },
  ...over,
})
const board = (...cells: PayCell[]) => [{ lab: 'openai' as const, date: '2026-12-09', cells }]

describe('emptyPayCells', () => {
  it('passes a median with roles behind it, compared a week back or not at all', () => {
    expect(emptyPayCells(board(cell(), cell({ previous: null })))).toEqual([])
  })

  // /hiring pay, 2026-12-09: every row read 0% against the reading the day before.
  it('flags a change measured on a reading under a week old', () => {
    const c = cell({ previous: { date: '2026-12-08', median: 397_500 } })
    expect(emptyPayCells(board(c))).toEqual([
      'openai Research: change measured on 2026-12-08 (397500), 1 days before 2026-12-09',
    ])
  })

  it('flags a median with no roles behind it, and one outside its quartiles', () => {
    const cells = [
      cell({ median: 0, p25: 0, p75: 0, n: 0, previous: null }),
      cell({ median: 500_000, previous: null }),
    ]
    expect(emptyPayCells(board(...cells))).toEqual([
      'openai Research: a median of 0 from 0 roles',
      'openai Research: median 500000 outside its quartiles 283500 to 440000',
    ])
  })
})
