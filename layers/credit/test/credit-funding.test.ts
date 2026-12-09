import { describe, expect, it } from 'vitest'

import { fixtureText } from '#layers/core/test/pipeline/fixtures'
import { pageText } from '#layers/core/server/utils/quote-match'
import { parseAtmSales, periodStart } from '../server/parse/atm-sales'
import { cashFlowReport, classifyLine, parseCashFlow } from '../server/parse/cash-flow'
import { parseFormD } from '../server/parse/form-d'
import { parseForeignReport } from '../server/parse/raises'
import { filingText } from '../server/parse/text'

// The raise checks against the filings themselves, fetched 2026-12-09: the cash-flow
// statements of 10-Qs, 10-Ks and a 20-F (fixtures/credit/cash-flow/), the at-the-market sales
// those reports state (fixtures/credit/atm-sales/, trimmed around the program's note), Nebius's
// 6-K releases (fixtures/credit/raises/nebius-6-k-*) and the Form D notices of Crusoe and
// Lambda (fixtures/credit/form-d/). Every amount below is the one the filing states.

const statement = (name: string) => {
  const report = cashFlowReport(fixtureText(`fixtures/credit/cash-flow/${name}-summary.xml`))
  const s = parseCashFlow(fixtureText(`fixtures/credit/cash-flow/${name}.htm`))
  return { report, ...s }
}
/** Each line that counts, as bucket(+atm), element and its first column. */
const counted = (name: string) =>
  statement(name).financing.flatMap((l) => {
    const c = classifyLine(l.element, l.label)
    return c ? [[`${c.bucket}${c.atm ? '+atm' : ''}`, l.element, l.values[0]]] : []
  })

describe('cash-flow statements', () => {
  it('finds the statement in FilingSummary and reads its columns', () => {
    const s = statement('hut-10-q-2026-11-04')
    expect(s.report).toBe('R6.htm')
    expect(s.columns).toEqual([
      { months: 9, end: '2026-09-30' },
      { months: 9, end: '2025-09-30' },
    ])
  })

  it('reads every column Amazon prints: the quarter, the year to date and the trailing year', () => {
    expect(statement('amazon-10-q-2026-10-30').columns.map((c) => c.months)).toEqual([
      3, 3, 9, 9, 12, 12,
    ])
  })

  it('counts a company’s own tags by their label, at-the-market sales apart', () => {
    expect(counted('hut-10-q-2026-11-04')).toEqual([
      ['debt', 'hut:ProceedsFromLoansAndNotesPayables', 7_700_000_000],
      ['equity+atm', 'hut:ProceedsFromIssuanceOfCommonStockNet', 120_120_000],
      ['equity+atm', 'hut:SaleOfStockConsiderationReceivedOnAtMarketOffering', 144_088_000],
      ['equity', 'hut:SaleOfStockConsiderationReceivedOnNonAtMarketOffering', null],
    ])
    expect(counted('oracle-10-q-2026-09-11')).toEqual([
      ['equity+atm', 'us-gaap:ProceedsFromIssuanceOfCommonStock', 19_909_000_000],
      [
        'short-term',
        'orcl:ProceedsFromRepaymentsOfShort-TermFinancingRelatedToCapitalExpendituresNet',
        -830_000_000,
      ],
    ])
  })

  it('leaves out what employees pay in, options, warrants exercised and the catch-all', () => {
    const goog = counted('alphabet-10-q-2026-10-29').map((c) => c[1])
    expect(goog).not.toContain('goog:NetProceedsPaymentsRelatedToStockBasedAwardActivities')
    expect(goog).not.toContain('us-gaap:ProceedsFromPaymentsForOtherFinancingActivities')
    expect(counted('microsoft-10-k-2026-07-29')).toEqual([
      ['short-term', 'us-gaap:ProceedsFromRepaymentsOfShortTermDebtMaturingInThreeMonthsOrLess', 0],
      ['debt', 'us-gaap:ProceedsFromDebtMaturingInMoreThanThreeMonths', 0],
    ])
  })

  it('keeps partners’ money apart from the company’s own raises', () => {
    expect(counted('alphabet-10-q-2026-10-29')).toContainEqual([
      'partners',
      'us-gaap:ProceedsFromMinorityShareholders',
      3_758_000_000,
    ])
  })

  it('stops at the financing total, so a 20-F’s continuing-operations line is not a raise', () => {
    expect(counted('nebius-20-f-2026-04-30')).toEqual([
      ['equity', 'us-gaap:ProceedsFromSaleOfTreasuryStock', 1_150_000_000],
      ['debt', 'us-gaap:ProceedsFromIssuanceOfLongTermDebt', 4_162_500_000],
      [
        'equity',
        'nbis:ProceedsFromIssuanceOfSimpleAgreementForFutureEquityInstruments',
        100_000_000,
      ],
    ])
  })
})

const sales = (name: string, filed: string) =>
  parseAtmSales(pageText(fixtureText(`fixtures/credit/atm-sales/${name}.htm`)), filed).map((s) => [
    s.period_start,
    s.period_end,
    s.months,
    s.shares,
    s.currency,
    s.amount,
    s.amount_basis,
  ])

describe('at-the-market sales in the periodic reports', () => {
  it('counts a span back from its end', () => {
    expect(periodStart('2026-09-30', 9)).toBe('2026-01-01')
    expect(periodStart('2026-08-31', 3)).toBe('2026-06-01')
  })

  it('reads a quarter’s sales, net of fees where the filing says so', () => {
    expect(sales('oracle-10-q-2026-09-11', '2026-09-11')).toEqual([
      ['2026-06-01', '2026-08-31', 3, 141_000_000, 'USD', 19_900_000_000, 'net-proceeds'],
    ])
    expect(sales('cipher-10-q-2026-11-02', '2026-11-02')).toEqual([
      ['2026-01-01', '2026-09-30', 9, 5_496_993, 'USD', 129_200_000, 'net-proceeds'],
    ])
  })

  it('spreads "respectively" over the three and nine months', () => {
    expect(sales('terawulf-10-q-2026-11-06', '2026-11-06')).toEqual([
      ['2026-07-01', '2026-09-30', 3, 0, 'USD', 0, 'net-proceeds'],
      ['2026-01-01', '2026-09-30', 9, 10_875_298, 'USD', 196_000_000, 'net-proceeds'],
    ])
  })

  it('reads sales after the quarter, up to the filing date', () => {
    expect(sales('iren-10-q-2026-11-05', '2026-11-05')).toEqual([
      ['2026-10-01', '2026-11-05', null, 17_374_990, 'USD', 630_000_000, 'gross-proceeds'],
    ])
  })

  it('reads sales between two dates', () => {
    expect(sales('digital-realty-10-q-2026-10-30', '2026-10-30')).toEqual(
      expect.arrayContaining([
        ['2026-01-01', '2026-05-03', null, 7_300_000, 'USD', 1_300_000_000, 'net-proceeds'],
        ['2026-05-04', '2026-09-30', null, 8_600_000, 'USD', 1_600_000_000, 'net-proceeds'],
      ]),
    )
  })

  it('reads a parent’s and a subsidiary’s programs in one report', () => {
    const hut = sales('hut-10-q-2026-11-04', '2026-11-04')
    expect(hut).toHaveLength(5)
    expect(hut).toContainEqual([
      '2026-01-01',
      '2026-09-30',
      9,
      2_101_363,
      'USD',
      120_900_000,
      'gross-proceeds',
    ])
  })
})

const sixK = (name: string, filed: string) =>
  parseForeignReport(
    filingText(fixtureText(`fixtures/credit/raises/nebius-6-k-${name}.html`)),
    filed,
  )

describe('a foreign filer’s 6-K releases', () => {
  it('reads both convertible series at the closing', () => {
    const r = sixK('2026-08-24-closing', '2026-08-24')
    expect(r.verdict).toBe('read')
    expect(r.raises.map((x) => [x.instrument, x.event, x.amount, x.coupon, x.maturity])).toEqual([
      ['convertible-notes', 'closed', 3_450_000_000, 0.5, '2030-07-01'],
      ['convertible-notes', 'closed', 2_300_000_000, 4.5, '2034-07-01'],
    ])
  })

  it('reads the pricing, and ignores the announcement that comes before it', () => {
    expect(sixK('2026-08-20-pricing', '2026-08-20').raises.map((x) => [x.event, x.amount])).toEqual(
      [
        ['priced', 3_000_000_000],
        ['priced', 2_000_000_000],
      ],
    )
    expect(sixK('2026-08-19-proposed', '2026-08-19').verdict).toBe('not-a-raise')
  })

  it('keeps the coupon as the release prints it', () => {
    const r = sixK('2026-03-20-closing', '2026-03-20')
    expect(r.raises.map((x) => [x.amount, x.coupon])).toEqual([
      [2_587_500_000, 1.25],
      [1_750_000_000, 2.625],
    ])
    expect(r.raises[1]!.label).toContain('2.625%')
  })

  it('reads a secured facility as a commitment', () => {
    for (const [name, amount] of [
      ['2026-07-17-secured-debt', 775_000_000],
      ['2026-10-22-citi-facility', 3_500_000_000],
    ] as const) {
      expect(sixK(name, name.slice(0, 10)).raises).toEqual([
        expect.objectContaining({
          instrument: 'loan',
          event: 'signed',
          amount,
          amount_basis: 'commitment',
        }),
      ])
    }
  })

  it('says a meeting notice and a results release raise nothing', () => {
    expect(sixK('2026-08-26-agm', '2026-08-26').verdict).toBe('not-a-raise')
    expect(sixK('2026-11-12-results', '2026-11-12').verdict).toBe('not-a-raise')
  })
})

const formD = (name: string) => parseFormD(fixtureText(`fixtures/credit/form-d/${name}.xml`))

describe('Form D notices', () => {
  it('reads an offering’s size, what was sold and to how many investors', () => {
    expect(formD('crusoe-d-2026-09-17-b')).toMatchObject({
      form: 'D',
      previous_accession: null,
      total_offering: 3_901_017_922,
      amount_sold: 3_108_543_889,
      investors: 108,
    })
    expect(formD('lambda-d-2024-02-16')).toMatchObject({
      amount_sold: 319_999_978,
      first_sale: '2023-10-05',
    })
  })

  it('links an amendment to the notice it amends, under the name filed then', () => {
    expect(formD('crusoe-d-a-2024-02-08')).toMatchObject({
      issuer: 'Crusoe Energy Holdings Inc.',
      form: 'D/A',
      previous_accession: '0001924674-23-000001',
      total_offering: 200_000_000,
      amount_sold: 192_423_000,
    })
  })

  it('refuses a document that is not a Form D', () => {
    expect(() => parseFormD('<edgarSubmission><submissionType>8-K</submissionType>')).toThrow()
  })
})
