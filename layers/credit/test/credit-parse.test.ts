import { describe, expect, it } from 'vitest'

import { fixtureText } from '#layers/core/test/pipeline/fixtures'
import { parsePricingRelease } from '../server/parse/pricing-release'
import { parseRatings } from '../server/parse/ratings'
import { parseTermSheet } from '../server/parse/term-sheet'
import { filingText } from '../server/parse/text'
import { parseParCurve, parYieldAt } from '../server/parse/treasury'
import { spreadAt } from '../server/spreads'
import { creditComposite, creditNotch } from '../shared/utils/credit-ratings'

// The credit parsers against the filings themselves (fixtures/credit/, fetched 2026-11-29).
// Every spread below is the one the term sheet prints; the parser's check compares it with
// the sheet's own benchmark yield and yield.

const sheet = (name: string, filed = '2000-01-01') => {
  const out = parseTermSheet(filingText(fixtureText(`fixtures/credit/${name}`)), filed)
  if (!out) throw new Error(`${name}: no tranche read`)
  return out
}
const byYear = (s: ReturnType<typeof sheet>, year: string) =>
  s.tranches.find((t) => t.maturity.startsWith(year) && t.rate_type === 'fixed')!

describe('pricing term sheets', () => {
  it('reads Oracle’s February deal: a block per tranche, a floating tranche, three ratings in order', () => {
    const s = sheet('oracle-fwp-2026-02-02.html')
    expect(s.trade_date).toBe('2026-02-02')
    expect(s.settlement_date).toBe('2026-02-04')
    expect(s.tranches).toHaveLength(8)
    expect(s.tranches.reduce((n, t) => n + (t.principal ?? 0), 0)).toBe(25_000_000_000)
    const floating = s.tranches.find((t) => t.rate_type === 'floating')!
    expect(floating).toMatchObject({ spread_bp: null, coupon: null, maturity: '2029-02-04' })
    expect(byYear(s, '2031')).toMatchObject({
      coupon: 4.95,
      spread_bp: 115,
      benchmark_yield: 3.838,
      yield: 4.988,
      benchmark_kind: 'treasury',
      check: 'ok',
      cusip: '68389XDX0',
      tenor_years: 5,
    })
    expect(s.ratings).toMatchObject({
      moodys: 'Baa2',
      moodys_outlook: 'negative',
      sp: 'BBB',
      sp_outlook: 'negative',
      fitch: 'BBB',
      fitch_outlook: 'stable',
      notch: 9,
    })
  })

  it('reads Oracle’s November deal after S&P’s cut', () => {
    const s = sheet('oracle-fwp-2026-11-02.html')
    expect(byYear(s, '2031')).toMatchObject({ spread_bp: 275, check: 'ok' })
    expect(byYear(s, '2033').spread_bp).toBe(305)
    expect(s.ratings).toMatchObject({ sp: 'BBB-', sp_outlook: 'stable', notch: 9 })
  })

  it('reads Meta’s layout, every tranche inside each field', () => {
    const oct = sheet('meta-fwp-2025-10-30.html')
    expect(oct.tranches.map((t) => t.spread_bp)).toEqual([50, 70, 78, 88, 98, 110])
    expect(oct.tranches.every((t) => t.check === 'ok')).toBe(true)
    expect(oct.ratings).toMatchObject({ moodys: 'Aa3', sp: 'AA-', notch: 4 })
    const nov = sheet('meta-fwp-2026-11-03.html')
    expect(byYear(nov, '2031').spread_bp).toBe(110)
    expect(byYear(nov, '2036').spread_bp).toBe(160)
    expect(nov.ratings).toMatchObject({
      sp: 'AA-',
      sp_outlook: 'negative',
      moodys_outlook: 'stable',
    })
  })

  it('reads Meta’s euro deal as euro, over Bunds, not Treasuries', () => {
    const s = sheet('meta-fwp-2026-11-04-eur.html')
    expect(s.tranches).toHaveLength(6)
    expect(s.tranches.every((t) => t.currency === 'EUR' && t.benchmark_kind === 'other')).toBe(true)
    expect(byYear(s, '2031')).toMatchObject({
      principal: 1_750_000_000,
      spread_bp: 129,
      check: 'ok',
    })
  })

  it('reads NVIDIA’s tranches past its deal-size line', () => {
    const s = sheet('nvidia-fwp-2026-06-15.html')
    expect(s.tranches).toHaveLength(7)
    expect(s.tranches.map((t) => t.spread_bp)).toEqual([20, 25, 35, 45, 50, 60, 65])
    expect(s.tranches.every((t) => t.check === 'ok')).toBe(true)
    expect(s.ratings).toMatchObject({ moodys: 'Aa1', moodys_outlook: 'positive', sp: 'AA' })
  })

  it('reads the sweep’s other layouts: table cells, no colons, unnamed agencies', () => {
    const abbvie = sheet('abbvie-fwp-2026-02-25.html')
    expect(abbvie.tranches.filter((t) => t.rate_type === 'floating')).toHaveLength(1)
    expect(byYear(abbvie, '2031')).toMatchObject({ spread_bp: 53, check: 'ok' })
    expect(abbvie.ratings).toMatchObject({ moodys: 'A2', sp: 'A-', notch: 7 })

    const intel = sheet('intel-fwp-2026-04-27.html')
    expect(byYear(intel, '2031')).toMatchObject({ principal: 1_000_000_000, spread_bp: 75 })
    // Two S&P-scale ratings and no agency named: neither is S&P's or Fitch's, but both count.
    expect(intel.ratings).toMatchObject({ moodys: 'Baa2', sp: null, fitch: null, notch: 9 })

    const pg = sheet('pg-fwp-2026-10-26.html')
    expect(pg.trade_date).toBe('2026-10-26')
    expect(pg.tranches.map((t) => t.spread_bp)).toEqual([30, 40, 50, 60])

    const amd = sheet('amd-fwp-2026-08-13.html')
    expect(amd.tranches.map((t) => t.spread_bp)).toEqual([43, 70, 80, 90])
    expect(amd.ratings).toMatchObject({ moodys: 'A1', sp: 'A', notch: 6 })
  })

  it('reads a floating block before a listed layout, and keeps mixed benchmarks out', () => {
    const s = sheet('amazon-fwp-2026-03-11-eur.html')
    expect(s.tranches).toHaveLength(8)
    expect(s.tranches[0]).toMatchObject({
      rate_type: 'floating',
      currency: 'EUR',
      principal: 1_750_000_000,
    })
    // A Bund spread printed beside a mid-swap yield doesn't add up, so it counts nowhere.
    expect(
      s.tranches.filter((t) => t.rate_type === 'fixed').every((t) => t.check === 'mismatch'),
    ).toBe(true)
    expect(s.ratings).toMatchObject({ moodys: 'A1', sp: 'AA', fitch: 'AA-' })
  })

  it('reads tranches named after each value, with the maturities before the principal', () => {
    const s = sheet('baker-hughes-fwp-2026-03-05.html')
    expect(s.tranches.map((t) => t.spread_bp)).toEqual([45, 65, 75, 90, 110])
    expect(s.tranches.every((t) => t.check === 'ok')).toBe(true)
    expect(byYear(s, '2031')).toMatchObject({ principal: 1_250_000_000, maturity: '2031-06-15' })
  })

  it('reads nothing from a page with no tranche', () => {
    expect(
      parseTermSheet('Issuer Free Writing Prospectus. Nothing priced here.', '2026-01-01'),
    ).toBe(null)
  })
})

describe('8-K pricing releases', () => {
  const release = (name: string) =>
    parsePricingRelease(filingText(fixtureText(`fixtures/credit/${name}`)), '2000-01-01')

  it('reads CoreWeave’s 144A notes, the maturity year only', () => {
    const r = release('coreweave-8k-pricing-2025-05-21.html')
    expect(r.trade_date).toBe('2025-05-21')
    expect(r.notes).toEqual([
      expect.objectContaining({
        currency: 'USD',
        principal: 2_000_000_000,
        coupon: 9.25,
        maturity: '2030-07-01',
        maturity_precision: 'year',
        price_to_public: null,
      }),
    ])
  })

  it('keeps an add-on’s issue price, so its coupon isn’t read as its yield', () => {
    const r = release('coreweave-8k-pricing-2026-04-16.html')
    expect(r.notes[0]).toMatchObject({ coupon: 9.75, price_to_public: 102 })
  })

  it('leaves convertible notes out', () => {
    const r = release('coreweave-8k-pricing-2026-09-18.html')
    expect(r.notes).toEqual([])
    expect(r.convertibles).toBe(1)
  })
})

describe('the Treasury par curve', () => {
  it('reads each whole-month tenor and interpolates between them', () => {
    const points = parseParCurve(fixtureText('fixtures/credit/treasury-par-curve-2026.csv'))
    const day = points.filter((p) => p.date === '2026-11-27')
    expect(day.find((p) => p.tenor_months === 120)?.yield).toBe(4.94)
    expect(day.find((p) => p.tenor_months === 60)?.yield).toBe(4.74)
    // 1.5 months has no whole-month tenor.
    expect(day.some((p) => p.tenor_months === 1.5)).toBe(false)
    expect(parYieldAt(day, 6)).toBe(4.78)
    expect(parYieldAt(day, 40)).toBe(null)
  })
})

describe('ratings and spreads', () => {
  it('maps both scales to one notch and takes the index composite', () => {
    expect(creditNotch('BBB-')).toBe(10)
    expect(creditNotch('Baa3')).toBe(10)
    expect(creditNotch('Ba1')).toBe(11)
    expect(creditComposite(['Baa2', 'BBB-', 'BBB'])).toBe(9)
    expect(creditComposite(['Baa3', 'BB+'])).toBe(11)
    expect(creditComposite([null])).toBe(null)
  })

  it('reads an agency named before or after a rating', () => {
    expect(parseRatings('Ratings: Moody’s: Aa3 (Positive); S&P: AA- (Stable)')).toMatchObject({
      moodys: 'Aa3',
      sp: 'AA-',
      sp_outlook: 'stable',
    })
    expect(
      parseRatings(
        'Ratings: A2 (Stable) by Moody’s Investors Service / A- (Stable) by Standard & Poor’s',
      ),
    ).toMatchObject({ moodys: 'A2', sp: 'A-' })
  })

  it('takes a deal’s spread at a tenor between its tranches, or one within a year', () => {
    const pts = [
      { tenor_years: 3, spread_bp: 240 },
      { tenor_years: 5, spread_bp: 275 },
      { tenor_years: 7, spread_bp: 305 },
    ]
    expect(spreadAt(pts, 5)).toBe(275)
    expect(spreadAt(pts, 6)).toBe(290)
    expect(spreadAt(pts, 7.8)).toBe(305)
    expect(spreadAt(pts, 10)).toBe(null)
  })
})
