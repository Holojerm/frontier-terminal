import { describe, expect, it } from 'vitest'

import { EMPTY } from '#layers/core/shared/utils/empty-states'
import {
  archivedPriceGap,
  archivedReachGap,
  contractGap,
  ercotFigureGap,
  gridLoadGap,
  gridTickersGap,
  gridYoyGap,
  historyMedianGap,
  printYoyGap,
  revenuePerMwGap,
  siteDebtSizeGap,
  siteH100eGap,
  siteNamesGap,
} from '../shared/utils/compute-gaps'
import { dealSizeGap } from '../../credit/shared/utils/credit-gaps'
import type { FrontierContractRow } from '../shared/utils/compute-views'
import type { ErcotMonth, GridMonth } from '../shared/utils/grid-load'

// One resolver per absent figure on /power, /compute and /hardware (DESIGN.md › Empty states
// and gaps). Each is null exactly when the figure exists, and a real zero is a figure.

describe('site figures', () => {
  it('keeps a planned site’s zero and states a missing H100e count', () => {
    expect(siteH100eGap({ name: 'Abilene', h100e: 0 })).toBeNull()
    expect(siteH100eGap({ name: 'Abilene', h100e: 400_000 })).toBeNull()
    expect(siteH100eGap({ name: 'Abilene', h100e: null })).toMatchObject({
      title: EMPTY.notDisclosed,
      name: 'Why Abilene has no H100e figure',
    })
  })

  it('names the column Epoch leaves empty', () => {
    expect(siteNamesGap([{ name: 'Oracle' }], 'owner', 'Abilene')).toBeNull()
    expect(siteNamesGap([], 'owner', 'Abilene')?.reason).toBe(
      'Epoch AI’s data names no owner for this site.',
    )
    expect(siteNamesGap([], 'users', 'Abilene')?.reason).toBe(
      'Epoch AI’s data names no user for this site.',
    )
  })

  it('states a deal with no US-dollar principal', () => {
    expect(siteDebtSizeGap({ ticker: 'APLD', principal_usd: 2.35e9 })).toBeNull()
    expect(siteDebtSizeGap({ ticker: 'APLD', principal_usd: null })?.title).toBe(EMPTY.notDisclosed)
  })
})

describe('grid figures', () => {
  const month = { approved_mw: 9000, observed_peak_mw: null } as ErcotMonth
  const latest = (yoy: number | null): GridMonth => ({
    month: '2026-11',
    avg_mw: 50_000,
    yoy,
    coverage: 1,
  })

  it('states the one ERCOT figure a month lacks', () => {
    expect(ercotFigureGap(month, 'approved_mw')).toBeNull()
    expect(ercotFigureGap(month, 'observed_peak_mw')?.title).toBe(EMPTY.notDisclosed)
  })

  it('tells a grid with no month from one with no month a year before', () => {
    const none = { short: 'PJM', latest: null }
    expect(gridLoadGap(none)?.title).toBe(EMPTY.notReadable)
    // With no month at all the change states the same gap as the load.
    expect(gridYoyGap(none)).toEqual(gridLoadGap(none))
    expect(gridYoyGap({ short: 'PJM', latest: latest(null) })?.title).toBe(EMPTY.notDisclosed)
    // A flat year is a real zero.
    expect(gridYoyGap({ short: 'PJM', latest: latest(0) })).toBeNull()
  })

  it('states a grid no listed company is tied to', () => {
    expect(gridTickersGap({ short: 'TVA', tickers: [] })?.title).toBe(EMPTY.notDisclosed)
    expect(gridTickersGap({ short: 'TVA', tickers: [{}] as never })).toBeNull()
  })
})

describe('contract figures', () => {
  const c = {
    buyer: 'Anthropic',
    seller: 'Microsoft',
    capacity_mw: 1000,
    gpus: null,
    gpu_model: null,
    term_years: null,
    missing: 'The source states no term.',
    against_on_demand: null,
  } as FrontierContractRow

  it('states each figure the source leaves out', () => {
    expect(contractGap(c, 'capacity')).toBeNull()
    expect(contractGap(c, 'chips')?.reason).toBe('The source names no chip.')
    // The same words as the row's own gap cell (terminal-frontier-scale.ts › missing).
    expect(contractGap(c, 'term')?.reason).toBe(c.missing)
  })

  it('tells a contract with no rate from a week with no price held', () => {
    expect(contractGap(c, 'against')).toMatchObject({
      title: EMPTY.notDisclosed,
      reason: c.missing,
    })
    expect(contractGap({ ...c, term_years: 5, missing: null }, 'against')?.title).toBe(
      EMPTY.notCovered,
    )
    expect(
      contractGap({ ...c, missing: null, against_on_demand: { low: 1, high: 2 } }, 'against'),
    ).toBeNull()
  })
})

describe('prices and prints', () => {
  it('states the first quarter, which has none before it to average with', () => {
    expect(revenuePerMwGap({ quarter: 'Q1 2025', revenue_per_mw: null })?.title).toBe(
      EMPTY.notDisclosed,
    )
    expect(revenuePerMwGap({ quarter: 'Q2 2025', revenue_per_mw: 2.1e6 })).toBeNull()
  })

  it('states a history date no provider priced, and never a zero price', () => {
    expect(historyMedianGap(2.49, 'H100')).toBeNull()
    expect(historyMedianGap(0, 'H100')).toBeNull()
    for (const none of [null, undefined]) {
      const gap = historyMedianGap(none, 'B200')
      expect(gap?.title).toBe(EMPTY.notReadable)
      expect(gap?.reason).toMatch(/B200/)
    }
  })

  it('gives a site’s notes the reason /credit gives the same deal', () => {
    const deal = { principal_usd: null, ticker: 'CRWV' }
    expect(siteDebtSizeGap(deal)?.reason).toBe(dealSizeGap(deal)?.reason)
    expect(siteDebtSizeGap(deal)?.title).toBe(dealSizeGap(deal)?.title)
  })

  it('names the GPU an archived copy does not list', () => {
    const copy = { h100: 2.49, b200: null }
    expect(archivedPriceGap(copy, 'h100')).toBeNull()
    expect(archivedPriceGap(copy, 'b200')?.reason).toMatch(/B200/)
  })

  it('tells a provider never read from one whose copies list no H100', () => {
    expect(archivedReachGap([], 'Lambda')?.title).toBe(EMPTY.notReadable)
    expect(archivedReachGap([{ h100: null }], 'Lambda')?.title).toBe(EMPTY.notDisclosed)
    expect(archivedReachGap([{ h100: null }, { h100: 2 }], 'Lambda')).toBeNull()
  })

  it('credits the source that prints, or would have held, the change on a year', () => {
    expect(printYoyGap('tw_revenue', 0)).toBeNull()
    expect(printYoyGap('tw_revenue', null)?.reason).toMatch(/^TWSE/)
    expect(printYoyGap('kr_chip_exports', null)?.reason).toMatch(/Korea Customs/)
    expect(printYoyGap('kr_hs8542_exports', null)?.reason).toMatch(/^UN Comtrade/)
  })
})
