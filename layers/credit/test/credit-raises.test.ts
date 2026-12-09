import { describe, expect, it } from 'vitest'

import { fixtureText } from '#layers/core/test/pipeline/fixtures'
import { parsePricingRelease } from '../server/parse/pricing-release'
import {
  isFeeExhibit,
  parseCurrentReport,
  parseProspectus,
  RAISE_CLASS,
  releaseRaises,
} from '../server/parse/raises'
import { filingText } from '../server/parse/text'

// The capital-raises readers against the filings themselves (fixtures/credit/raises/,
// fetched 2026-12-09): closing 8-Ks (Items 2.03 and 3.02) and prospectus supplements
// (424B2/3/5). Every amount below is the one the filing states.

const text = (name: string) => filingText(fixtureText(`fixtures/credit/raises/${name}.html`))
const closing = (name: string, filed: string) => parseCurrentReport(text(name), filed)
const prospectus = (name: string, filed: string) => parseProspectus(text(name), filed)

describe('closing 8-Ks', () => {
  it('reads CoreWeave’s June notes, dollar and euro, which no pricing release announced', () => {
    const r = closing('coreweave-closing-2026-06-18', '2026-06-18')
    expect(r.verdict).toBe('read')
    expect(r.raises).toEqual([])
    expect(r.notes.map((n) => [n.currency, n.principal, n.coupon, n.maturity])).toEqual([
      ['USD', 1_250_000_000, 9.625, '2032-07-15'],
      ['EUR', 2_000_000_000, 8.5, '2032-07-15'],
    ])
  })

  it('reads a convertible’s closing with its conversion price and premium', () => {
    const r = closing('coreweave-closing-2026-09-22', '2026-09-22')
    expect(r.notes).toEqual([])
    expect(r.raises).toEqual([
      expect.objectContaining({
        instrument: 'convertible-notes',
        event: 'closed',
        amount: 4_200_000_000,
        amount_basis: 'principal',
        coupon: 2.875,
        maturity: '2033-04-01',
        conversion_price: 97.85,
        conversion_premium_pct: 22.5,
      }),
    ])
  })

  it('reads a zero-coupon convertible and one without a stated premium', () => {
    expect(closing('cipher-closing-2026-10-16', '2026-10-16').raises[0]).toMatchObject({
      amount: 850_000_000,
      coupon: 0,
      maturity: '2032-11-01',
      conversion_premium_pct: null,
    })
    expect(closing('iren-closing-2026-05-14', '2026-05-14').raises[0]).toMatchObject({
      amount: 3_000_000_000,
      coupon: 1,
      maturity: '2033-12-01',
    })
    expect(closing('coreweave-closing-2025-12-11', '2025-12-11').raises[0]).toMatchObject({
      amount: 2_587_500_000,
      conversion_premium_pct: 25,
    })
  })

  it('reads campus notes whose size the closing states after the coupon', () => {
    const r = closing('applied-digital-closing-2026-06-16', '2026-06-16')
    expect(r.notes).toEqual([
      expect.objectContaining({
        principal: 1_590_000_000,
        coupon: 7,
        label: '7.000% notes due 2031',
      }),
    ])
  })

  it('reads a delayed draw term loan as a commitment, not money drawn', () => {
    expect(closing('coreweave-ddtl-2026-05-18', '2026-05-18').raises).toEqual([
      expect.objectContaining({
        instrument: 'loan',
        event: 'signed',
        amount: 3_100_000_000,
        amount_basis: 'commitment',
        label: 'delayed draw term loan facility',
      }),
    ])
    expect(closing('core-scientific-credit-2026-08-27', '2026-08-27').raises[0]).toMatchObject({
      amount: 100_000_000,
      label: 'revolving credit facility',
    })
  })

  it('reads NVIDIA’s private purchase of CoreWeave shares', () => {
    expect(closing('coreweave-placement-2026-01-26', '2026-01-26').raises).toEqual([
      expect.objectContaining({
        instrument: 'private-placement',
        date: '2026-01-23',
        amount: 2_000_000_000,
        shares: 22_935_780,
        price: 87.2,
      }),
    ])
  })

  it('says a guarantee of someone else’s lease is not a raise', () => {
    expect(closing('applied-digital-guarantee-2026-03-04', '2026-03-04')).toMatchObject({
      verdict: 'not-a-raise',
      detail: 'a guarantee or backstop of another party’s obligations',
    })
  })
})

describe('prospectus supplements', () => {
  it('reads CoreWeave’s December shares, pre-funded warrants and warrants', () => {
    const r = prospectus('coreweave-424b2-2026-12-07', '2026-12-09')
    expect(r.verdict).toBe('read')
    expect(r.raises).toEqual([
      expect.objectContaining({
        instrument: 'common-stock',
        event: 'priced',
        date: '2026-12-07',
        amount: 2_999_999_785,
        amount_basis: 'gross-proceeds',
        shares: 50_000_000,
        price: 60,
        reference_price: 47.94,
        reference_date: '2026-12-04',
        warrants: 50_000_000,
        warrant_strike: 95,
        warrant_expiry: '2031-12-19',
      }),
    ])
  })

  it('takes a filing-fee exhibit, not the prospectus, for what it is', () => {
    expect(isFeeExhibit(text('coreweave-424b2-fees-2026-12-07'))).toBe(true)
    expect(isFeeExhibit(text('coreweave-424b2-2026-12-07'))).toBe(false)
  })

  it('reads mandatory convertible preferred at its liquidation preference', () => {
    expect(prospectus('meta-424b5-mandatory-2026-10-28', '2026-10-28').raises[0]).toMatchObject({
      instrument: 'mandatory-convertible',
      amount: 12_500_000_000,
      shares: 250_000_000,
      price: 50,
      coupon: 6.5,
    })
    expect(prospectus('oracle-424b5-mandatory-2026-02-04', '2026-02-04').raises[0]).toMatchObject({
      amount: 5_000_000_000,
      coupon: 6.5,
      maturity: '2029-01-15',
    })
    expect(prospectus('alphabet-424b5-mandatory-2026-06-04', '2026-06-04').raises[0]).toMatchObject(
      { amount: 8_375_000_000, coupon: 6.25 },
    )
  })

  it('reads at-the-market programs by their cap, in dollars or shares', () => {
    expect(prospectus('oracle-424b5-atm-2026-02-02', '2026-02-02').raises[0]).toMatchObject({
      instrument: 'atm-program',
      event: 'program',
      amount: 20_000_000_000,
      amount_basis: 'program-size',
    })
    expect(prospectus('coreweave-424b5-atm-2026-09-17', '2026-09-17').raises[0]).toMatchObject({
      instrument: 'atm-program',
      amount: null,
      shares: 35_000_000,
    })
  })

  it('reads underwritten and direct share offerings', () => {
    expect(prospectus('oracle-424b5-common-2026-11-04', '2026-11-04').raises[0]).toMatchObject({
      instrument: 'common-stock',
      shares: 86_206_897,
      price: 116,
      reference_price: 130.67,
    })
    expect(prospectus('nebius-424b5-common-2025-09-12', '2025-09-12').raises[0]).toMatchObject({
      shares: 10_810_811,
      price: 92.5,
    })
    expect(prospectus('terawulf-424b5-common-2026-04-16', '2026-04-16').raises[0]).toMatchObject({
      shares: 47_400_000,
      price: 19,
    })
    // IREN's direct offering, not the convertible its cover mentions beside it.
    expect(prospectus('iren-424b5-direct-2025-12-04', '2025-12-04').raises[0]).toMatchObject({
      instrument: 'common-stock',
      shares: 39_699_102,
      price: 41.12,
    })
  })

  it('reads a registered convertible and listed preferred', () => {
    expect(prospectus('cipher-424b5-convertible-2025-05-22', '2025-05-22').raises[0]).toMatchObject(
      {
        instrument: 'convertible-notes',
        amount: 150_000_000,
        coupon: 1.75,
        maturity: '2030-05-15',
      },
    )
    expect(
      prospectus('applied-digital-424b5-preferred-2024-05-17', '2024-05-17').raises[0],
    ).toMatchObject({ instrument: 'preferred', amount: 50_000_000, shares: 2_000_000, price: 25 })
  })

  it('says what each supplement that raises nothing is', () => {
    const why = (name: string, filed: string) => {
      const r = prospectus(name, filed)
      return [r.verdict, r.detail]
    }
    expect(why('coreweave-424b2-preliminary-2026-12-07', '2026-12-07')).toEqual([
      'not-a-raise',
      'a preliminary supplement',
    ])
    expect(why('cipher-424b5-hedge-2025-05-23', '2025-05-23')).toEqual([
      'not-a-raise',
      'shares sold by others: the company receives no proceeds',
    ])
    expect(why('equinix-424b2-notes-2026-12-08', '2026-12-08')).toEqual([
      'not-a-raise',
      'registered straight notes, read from their pricing term sheet',
    ])
    for (const [name, filed] of [
      ['core-scientific-424b3-resale-2025-04-08', '2025-04-08'],
      ['galaxy-424b3-resale-2026-02-26', '2026-02-26'],
      ['oracle-424b5-atm-agents-2026-06-23', '2026-06-23'],
      ['hut8-424b5-atm-2026-02-25', '2026-02-25'],
    ] as const) {
      expect(why(name, filed)[0], name).toBe('not-a-raise')
    }
  })
})

describe('convertibles in pricing releases', () => {
  it('turns a release’s convertible into a priced raise, not a straight note', () => {
    const t = filingText(fixtureText('fixtures/credit/coreweave-8k-pricing-2026-09-18.html'))
    const r = parsePricingRelease(t, '2026-09-18')
    expect(r.notes).toEqual([])
    const raises = releaseRaises(t, r.trade_date, r.convertible_notes)
    expect(raises).toEqual([
      expect.objectContaining({ instrument: 'convertible-notes', event: 'priced', coupon: 2.875 }),
    ])
    expect(RAISE_CLASS[raises[0]!.instrument]).toBe('hybrid')
  })
})
