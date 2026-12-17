import { describe, expect, it } from 'vitest'

import type { CreditDeal, CreditIssuerView, CreditTranche } from '../shared/types/credit'
import { curveAxisMax, dealCurve, issuerCurves } from '../shared/utils/credit-curve'

const tranche = (t: Partial<CreditTranche>): CreditTranche => ({
  label: '4.50% Notes due 2031',
  currency: 'USD',
  principal: 1e9,
  maturity: '2031-06-01',
  tenor_years: 5,
  coupon: 4.5,
  rate_type: 'fixed',
  spread_bp: 80,
  spread_basis: 'stated',
  benchmark: null,
  yield: null,
  check: 'ok',
  cusip: null,
  quote: '',
  ...t,
})

const deal = (trade_date: string, tranches: CreditTranche[]): CreditDeal =>
  ({
    offering_id: `o-${trade_date}`,
    trade_date,
    basis: 'term-sheet',
    tranches,
    source_url: `https://www.sec.gov/${trade_date}`,
    fetched_at: `${trade_date}T12:00:00Z`,
  }) as CreditDeal

const curve = (trade_date: string, ...points: [number, number][]) =>
  deal(
    trade_date,
    points.map(([tenor_years, spread_bp]) => tranche({ tenor_years, spread_bp })),
  )

const issuer = (deals: CreditDeal[]) =>
  ({ ticker: 'ORCL', name: 'Oracle', deals }) as CreditIssuerView

describe('dealCurve', () => {
  it('is the dollar tranches with a spread over Treasuries, shortest first', () => {
    const d = deal('2026-11-02', [
      tranche({ tenor_years: 10.25, spread_bp: 310, label: '8.000% notes due 2037' }),
      tranche({ tenor_years: 3, spread_bp: null, rate_type: 'floating' }),
      tranche({ tenor_years: 2, spread_bp: 115.1, currency: 'EUR' }),
      tranche({ tenor_years: 5, spread_bp: 275, spread_basis: 'derived' }),
    ])
    expect(dealCurve(d)).toEqual([
      { tenor: 5, spread: 275, label: '4.50% Notes due 2031', derived: true },
      { tenor: 10.25, spread: 310, label: '8.000% notes due 2037', derived: false },
    ])
  })
})

describe('issuerCurves', () => {
  const four = issuer([
    curve('2020-03-30', [5, 210], [10, 240]),
    curve('2025-09-24', [5, 75], [10, 105]),
    curve('2026-02-02', [5, 115], [10, 145]),
    curve('2026-11-02', [5, 275], [10.25, 310]),
  ])

  it('is the newest three deals with a curve, newest first', () => {
    const got = issuerCurves(four)
    expect(got.map((c) => c.trade_date)).toEqual(['2026-11-02', '2026-02-02', '2025-09-24'])
    expect(got[0]).toMatchObject({
      offering_id: 'o-2026-11-02',
      source_url: 'https://www.sec.gov/2026-11-02',
      fetched_at: '2026-11-02T12:00:00Z',
    })
  })

  it('skips a deal with one dollar spread: a point is not a curve', () => {
    const got = issuerCurves(
      issuer([
        curve('2025-09-24', [5, 75], [10, 105]),
        curve('2026-02-02', [5, 115], [10, 145]),
        curve('2026-12-07', [7.17, 140]),
      ]),
    )
    expect(got.map((c) => c.trade_date)).toEqual(['2026-02-02', '2025-09-24'])
  })

  it('is empty for a company with one curve: there is nothing to set it against', () => {
    expect(issuerCurves(issuer([curve('2026-02-02', [5, 115], [10, 145])]))).toEqual([])
    expect(issuerCurves(issuer([]))).toEqual([])
  })
})

describe('curveAxisMax', () => {
  it('ends the axis at the round maturity the longest tranche was sold as', () => {
    expect(curveAxisMax(10.25)).toBe(20)
    expect(curveAxisMax(30.03)).toBe(30)
    expect(curveAxisMax(40.04)).toBe(40)
    expect(curveAxisMax(50.02)).toBe(50)
    expect(curveAxisMax(7)).toBe(10)
  })
})
