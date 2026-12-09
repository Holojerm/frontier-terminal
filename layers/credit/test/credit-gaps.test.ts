import { describe, expect, it } from 'vitest'

import { siteDebtSizeGap } from '#layers/compute/shared/utils/compute-gaps'
import { EMPTY } from '#layers/core/shared/utils/empty-states'
import type { CreditDeal, CreditIssuerView, CreditTranche } from '../shared/types/credit'
import {
  atmSharesGap,
  cashFlowGap,
  dealHasNoSpread,
  dealRatingGap,
  dealSizeGap,
  dealSpreadGap,
  formDInvestorsGap,
  marketGap,
  obligationGap,
  raiseAmountGap,
  raiseTotalGap,
  spreadChangeGap,
} from '../shared/utils/credit-gaps'

// One resolver per absent figure on /credit (DESIGN.md › Empty states and gaps). Each reads
// only what /api/credit carries, and is null exactly when the figure exists.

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

const deal = (d: Partial<CreditDeal>): CreditDeal =>
  ({
    offering_id: 'o1',
    trade_date: '2026-06-01',
    basis: 'term-sheet',
    composite: 'BBB',
    spread_5y: 80,
    spread_10y: null,
    market_5y: 75,
    principal_usd: 1e9,
    tranches: [tranche({})],
    ...d,
  }) as CreditDeal

describe('dealSpreadGap', () => {
  it('is null at a tenor the deal prices, and names the tenor it has no notes near', () => {
    const d = deal({})
    expect(dealSpreadGap(d, 5)).toBeNull()
    expect(dealSpreadGap(d, 10)).toMatchObject({
      title: EMPTY.noneFiled,
      reason: 'None of the deal’s notes matures near 10 years.',
    })
    expect(dealHasNoSpread(d)).toBe(false)
  })

  it('tells another currency, floating-rate notes and an unstated spread apart', () => {
    const none = { spread_5y: null, spread_10y: null }
    const euro = deal({ ...none, tranches: [tranche({ currency: 'EUR' })] })
    expect(dealSpreadGap(euro, 5)?.reason).toMatch(/it is in EUR/)
    const floating = deal({
      ...none,
      tranches: [tranche({ rate_type: 'floating', label: 'Floating Rate Notes due 2028' })],
    })
    expect(dealSpreadGap(floating, 5)?.reason).toBe(
      'Floating-rate notes price over SOFR, not Treasuries.',
    )
    const unstated = deal({ ...none, tranches: [tranche({ spread_bp: null })] })
    expect(dealSpreadGap(unstated, 5)?.title).toBe(EMPTY.notDisclosed)
    expect(dealHasNoSpread(unstated)).toBe(true)
  })
})

describe('ratings, size and the market median', () => {
  it('says which document prints no rating', () => {
    expect(dealRatingGap(deal({}))).toBeNull()
    expect(dealRatingGap(deal({ composite: null }))?.reason).toBe(
      'The term sheet prints no rating.',
    )
    expect(dealRatingGap(deal({ composite: null, basis: 'pricing-release' }))?.reason).toMatch(
      /^A pricing release/,
    )
  })

  it('states one size gap on /credit and on /power’s site debt', () => {
    expect(dealSizeGap(deal({}))).toBeNull()
    const credit = dealSizeGap(deal({ principal_usd: null }))
    const power = siteDebtSizeGap({ ticker: 'APLD', principal_usd: null })
    expect(credit?.title).toBe(EMPTY.notDisclosed)
    expect({ title: power?.title, reason: power?.reason }).toEqual({
      title: credit?.title,
      reason: credit?.reason,
    })
  })

  it('gives the market gap the reason of whichever input is missing', () => {
    expect(marketGap(deal({}))).toBeNull()
    const noSpread = deal({ spread_5y: null, spread_10y: 120 })
    expect(marketGap(noSpread)).toEqual(dealSpreadGap(noSpread, 5))
    const unrated = deal({ composite: null, market_5y: null })
    expect(marketGap(unrated)).toEqual(dealRatingGap(unrated))
    expect(marketGap(deal({ market_5y: null }))?.title).toBe(EMPTY.noneFiled)
  })
})

describe('spreadChangeGap', () => {
  const issuer = (i: Partial<CreditIssuerView>): CreditIssuerView =>
    ({ name: 'AMD', filings: 'term-sheet', deals: [deal({})], change_5y: null, ...i }) as never

  it('counts the term sheets with a 5-year spread, and sets derived spreads aside', () => {
    expect(spreadChangeGap(issuer({ change_5y: 0 }))).toBeNull()
    expect(spreadChangeGap(issuer({}))?.reason).toMatch(/^Only one of its term sheets/)
    expect(spreadChangeGap(issuer({ deals: [] }))?.reason).toMatch(/^None of its term sheets/)
    expect(spreadChangeGap(issuer({ filings: 'pricing-release' }))?.title).toBe(EMPTY.notCovered)
  })
})

describe('raises', () => {
  const filings = { read: 2, not_a_raise: 1, unread: 0, pending: 0 }
  const totals = { raised_usd: 5e9, committed_usd: 0, programs_usd: 0 }

  it('says none filed once every filing is read, and not readable while some wait', () => {
    const read = { name: 'Cipher', totals, filings }
    expect(raiseTotalGap(read, 'raised')).toBeNull()
    expect(raiseTotalGap(read, 'committed')).toMatchObject({
      title: EMPTY.noneFiled,
      reason: 'No raise filing of its since 2024 reports a loan signed.',
    })
    const waiting = { ...read, filings: { ...filings, pending: 3, unread: 1 } }
    expect(raiseTotalGap(waiting, 'programs')).toMatchObject({
      title: EMPTY.notReadable,
      reason:
        'No filing read so far reports a program with a dollar cap. 4 raise filings wait to be read.',
    })
  })

  it('states a program sized in shares, a tagless cash-flow line and blank counts', () => {
    expect(raiseAmountGap({ amount: 1e9, shares: null })).toBeNull()
    expect(raiseAmountGap({ amount: null, shares: 1e6 })?.reason).toMatch(/in shares/)
    const filed = { debt: 0, short_term: 0, equity: 4e8, atm: 0, partners: 0 }
    expect(cashFlowGap({ filed }, 'equity')).toBeNull()
    expect(cashFlowGap({ filed }, 'debt')?.title).toBe(EMPTY.noneFiled)
    expect(atmSharesGap({ shares: null })?.title).toBe(EMPTY.notDisclosed)
    expect(atmSharesGap({ shares: 0 })).toBeNull()
    expect(formDInvestorsGap({ investors: null })?.title).toBe(EMPTY.notDisclosed)
    expect(formDInvestorsGap({ investors: 0 })).toBeNull()
  })
})

describe('obligationGap', () => {
  it('tells filings that state none from filings still waiting', () => {
    const read = { name: 'Oracle', filings_read: 11, filings_pending: 0 }
    expect(obligationGap(read, 'Guarantees')).toMatchObject({
      title: EMPTY.noneFiled,
      reason: 'None of its 11 10-Qs, 10-Ks and 20-Fs since 2024 states one.',
      name: 'Why Oracle shows no guarantees',
    })
    expect(obligationGap({ ...read, filings_pending: 2 }, 'Guarantees')).toMatchObject({
      title: EMPTY.notReadable,
      reason: 'None of the 11 read states one. 2 filings wait to be read.',
    })
  })
})
