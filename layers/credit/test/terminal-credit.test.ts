import { beforeEach, describe, expect, it } from 'vitest'

import { newIssueAlert } from '../server/alerts'
import { marketAt, repriceEvents } from '../server/spreads'

// The market median and the view, on deals made up here: five BBB issuers a month in
// two months, and one tracked company (Oracle's CIK) whose spread moved against them.

const URL = 'https://www.sec.gov/Archives/edgar/data/1/000000000026000001/x.htm'
const AT = '2026-11-03T00:00:00.000Z'

async function deal(o: {
  id: string
  cik: string
  ticker?: string | null
  scope: 'tracked' | 'sweep'
  trade_date: string
  notch: number
  spreads: [number, number][]
}) {
  await db.insert(schema.debtOfferings).values({
    id: o.id,
    cik: o.cik,
    ticker: o.ticker ?? null,
    issuer: o.ticker ? 'Oracle' : `Issuer ${o.cik}`,
    accession_no: '0000000000-26-000001',
    form: 'FWP',
    filed: o.trade_date,
    trade_date: o.trade_date,
    settlement_date: null,
    basis: 'term-sheet',
    scope: o.scope,
    moodys: 'Baa2',
    moodys_outlook: null,
    sp: o.notch === 10 ? 'BBB-' : 'BBB',
    sp_outlook: null,
    fitch: null,
    fitch_outlook: null,
    rating_notch: o.notch,
    ratings_text: null,
    raw_key: 'k',
    first_seen_at: AT,
    source_url: URL,
    fetched_at: AT,
  })
  let n = 0
  for (const [tenor, spread] of o.spreads) {
    await db.insert(schema.debtTranches).values({
      id: `${o.id}#${++n}`,
      offering_id: o.id,
      cik: o.cik,
      ticker: o.ticker ?? null,
      trade_date: o.trade_date,
      label: `notes due ${tenor}`,
      currency: 'USD',
      principal: 1e9,
      maturity: '2031-01-01',
      maturity_precision: 'day',
      tenor_years: tenor,
      coupon: 5,
      rate_type: 'fixed',
      price_to_public: 99.9,
      benchmark: 'UST',
      benchmark_kind: 'treasury',
      benchmark_yield: 4,
      spread_bp: spread,
      yield: 4 + spread / 100,
      spread_basis: 'stated',
      check: 'ok',
      cusip: null,
      quote: `+${spread} basis points`,
      source_url: URL,
      fetched_at: AT,
    })
  }
}

beforeEach(async () => {
  for (const t of [schema.debtOfferings, schema.debtTranches, schema.creditSweepMonths]) {
    await db.delete(t)
  }
  // Five BBB issuers in late January at 100bp, five in late October at 140bp: the market
  // widened 40bp between Oracle's two deals.
  for (let i = 0; i < 5; i++) {
    await deal({
      id: `feb-${i}`,
      cik: `${100 + i}`,
      scope: 'sweep',
      trade_date: '2026-01-2' + i,
      notch: 9,
      spreads: [
        [5, 100],
        [10, 130],
      ],
    })
    await deal({
      id: `nov-${i}`,
      cik: `${200 + i}`,
      scope: 'sweep',
      trade_date: '2026-10-2' + i,
      notch: 9,
      spreads: [
        [5, 140],
        [10, 170],
      ],
    })
  }
  await deal({
    id: 'orcl-feb',
    cik: '1341439',
    ticker: 'ORCL',
    scope: 'tracked',
    trade_date: '2026-02-02',
    notch: 9,
    spreads: [
      [3, 95],
      [5, 115],
      [7, 130],
    ],
  })
  await deal({
    id: 'orcl-nov',
    cik: '1341439',
    ticker: 'ORCL',
    scope: 'tracked',
    trade_date: '2026-11-02',
    notch: 9,
    spreads: [
      [3, 240],
      [5, 275],
      [7, 305],
    ],
  })
})

describe('the market median', () => {
  it('is the median deal spread at the tenor over the window, or nothing under five deals', async () => {
    const nov = await marketAt(db, 'bbb', 5, '2026-11-02', '1341439')
    expect(nov).toMatchObject({ median_bp: 140, deals: 5 })
    expect(await marketAt(db, 'a', 5, '2026-11-02')).toBe(null)
  })

  it('is served by month and rating on /api/credit', async () => {
    const data = await queryCredit(db)
    const bbb5 = data.market.find((m) => m.bucket === 'bbb' && m.tenor === 5)!
    expect(bbb5.points).toEqual([
      { month: '2026-01', median_bp: 100, deals: 5 },
      { month: '2026-10', median_bp: 140, deals: 5 },
    ])
    const oracle = data.issuers.find((i) => i.ticker === 'ORCL')!
    expect(oracle.deals.map((d) => d.spread_5y)).toEqual([115, 275])
    expect(oracle.change_5y).toBe(160)
    expect(oracle.deals[1]).toMatchObject({ composite: 'BBB', grade: 'investment grade' })
    expect(oracle.latest_priced).toBe('orcl-nov')
    // A company with no deal read is a gap, never a zero.
    expect(data.gaps.some((g) => g.id === 'issuer:MSFT')).toBe(true)
  })
})

describe('a company’s summary row', () => {
  it('reads its newest deal with a Treasury spread, past a newer euro deal', async () => {
    await deal({
      id: 'orcl-eur',
      cik: '1341439',
      ticker: 'ORCL',
      scope: 'tracked',
      trade_date: '2026-11-04',
      notch: 9,
      spreads: [],
    })
    const oracle = (await queryCredit(db)).issuers.find((i) => i.ticker === 'ORCL')!
    expect(oracle.deals.at(-1)?.offering_id).toBe('orcl-eur')
    expect(oracle.latest_priced).toBe('orcl-nov')
    expect(oracle.change_5y).toBe(160)
  })
})

describe('the repricing events the signals harness reads', () => {
  it('is each term sheet’s 5-year spread less the last one’s, dated its filing day', async () => {
    expect(await repriceEvents(db, 'ORCL')).toEqual([{ date: '2026-11-02', value: 160 }])
    expect(await repriceEvents(db, 'MSFT')).toEqual([])
  })
})

describe('the new-issue alert, net of the market', () => {
  it('measures Oracle’s move against BBB issuers’ over the same dates', async () => {
    const [nov] = await db
      .select()
      .from(schema.debtOfferings)
      .where(eq(schema.debtOfferings.id, 'orcl-nov'))
    const out = await newIssueAlert(db, nov!, new Date('2026-11-05T00:00:00Z'))
    expect(out?.alert.severity).toBe('critical')
    // 160bp wider at five years, 40bp of it the market's: 120bp net.
    expect(out?.alert.explanation).toContain('so net of the market the move is 120bp')
    const after = JSON.parse(out!.change.after_json!) as {
      spreads: { tenor: number; net: number }[]
    }
    expect(after.spreads.find((s) => s.tenor === 5)?.net).toBe(120)
  })
})

import { eq } from 'drizzle-orm'
