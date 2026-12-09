import { beforeEach, describe, expect, it } from 'vitest'

import { fixtureText } from '#layers/core/test/pipeline/fixtures'
import { parseCurrentReport, parseForeignReport, type RaiseTerms } from '../server/parse/raises'
import { filingText } from '../server/parse/text'
import { assignSeries, insertRaises, ownKey, sameDeal, type SeriesRow } from '../server/raise-store'
import { queryRaises } from '../server/utils/terminal-raises'

// One deal counts once. The filings of a deal (a pricing and its closing, a private sale
// agreed and then closed, the same loan in two reports) share a series_key; a tap, an
// accordion, a recital of an older facility and a quarter's restated notes are not new money.
// Real filings are fixtures/credit/raises/*; the three synthetic-* fixtures are minimal 8-Ks
// written for these tests, since no tracked company has filed those shapes yet.

const text = (name: string) => filingText(fixtureText(`fixtures/credit/raises/${name}.html`))

const CIK = '1769628'

/** A stored row as the store keeps it, from the terms a filing states. */
function row(
  accession_no: string,
  r: Partial<RaiseTerms> & Pick<RaiseTerms, 'instrument' | 'event' | 'date'>,
  extra: Partial<SeriesRow> = {},
): SeriesRow {
  const id = `${accession_no}#1`
  return {
    id,
    cik: CIK,
    currency: 'USD',
    amount: null,
    shares: null,
    coupon: null,
    maturity: null,
    label: '',
    accession_no,
    series_key: ownKey(CIK, r.instrument, id),
    first_seen_at: '2026-12-09T00:00:00Z',
    ...r,
    ...extra,
  }
}

/** The deals rows fall into: each a list of the accession numbers in it. */
function deals(rows: SeriesRow[]): string[][] {
  const keys = assignSeries(rows)
  const by = new Map<string, string[]>()
  for (const r of rows) by.set(keys.get(r.id)!, [...(by.get(keys.get(r.id)!) ?? []), r.id])
  return [...by.values()]
}

describe('a private sale agreed in one 8-K and closed in the next', () => {
  const signing = parseCurrentReport(text('synthetic-placement-signing'), '2026-03-03')
  const closing = parseCurrentReport(text('synthetic-placement-closing'), '2026-03-17')

  it('reads the signing as agreed and the closing as closed', () => {
    expect(signing.raises).toEqual([
      expect.objectContaining({
        instrument: 'private-placement',
        event: 'signed',
        date: '2026-03-02',
        amount: 500_000_000,
        label: '10,000,000 class A shares, privately',
      }),
    ])
    expect(closing.raises).toEqual([
      expect.objectContaining({
        instrument: 'private-placement',
        event: 'closed',
        date: '2026-03-16',
        amount: 500_000_000,
      }),
    ])
  })

  it('keeps CoreWeave’s completed sale to NVIDIA closed', () => {
    const read = parseCurrentReport(text('coreweave-placement-2026-01-26'), '2026-01-26')
    expect(read.raises[0]).toMatchObject({
      event: 'closed',
      label: expect.stringMatching(/sold privately$/),
    })
  })

  it('keys both filings to one deal', () => {
    const rows = [
      row('sign', signing.raises[0]!),
      row('close', closing.raises[0]!, { first_seen_at: '2026-12-08T00:00:00Z' }),
    ]
    expect(deals(rows)).toEqual([['sign#1', 'close#1']])
    // The deal keeps the key of the row stored first, whichever filing it came from.
    expect(assignSeries(rows).get('sign#1')).toBe(ownKey(CIK, 'private-placement', 'close#1'))
  })

  it('keeps two sales of the same size apart when more than 45 days lie between them', () => {
    const later = { ...closing.raises[0]!, date: '2026-06-01' }
    expect(deals([row('sign', signing.raises[0]!), row('later', later)])).toHaveLength(2)
  })
})

describe('convertibles', () => {
  const note = (accession_no: string, date: string, event: 'priced' | 'closed', amount: number) =>
    row(accession_no, {
      instrument: 'convertible-notes',
      event,
      date,
      amount,
      coupon: 0,
      maturity: '2030-07-01',
    })

  it('keeps two same-coupon notes due the same year apart, though an old key joined them', () => {
    const old = `${CIK}|convertible-notes|USD|0|2030`
    const rows = [
      { ...note('jan', '2026-01-10', 'closed', 1_000_000_000), series_key: old },
      { ...note('jun', '2026-06-20', 'closed', 2_000_000_000), series_key: old },
    ]
    const keys = assignSeries(rows)
    // The first keeps the published key, so its alert's id holds; the second gets its own.
    expect(keys.get('jan#1')).toBe(old)
    expect(keys.get('jun#1')).toBe(ownKey(CIK, 'convertible-notes', 'jun#1'))
  })

  it('joins a pricing to its upsized closing, and keeps a tap inside 45 days apart', () => {
    const rows = [
      note('price', '2026-01-10', 'priced', 1_000_000_000),
      note('close', '2026-01-15', 'closed', 1_150_000_000),
      note('tap-price', '2026-02-01', 'priced', 500_000_000),
      note('tap-close', '2026-02-05', 'closed', 500_000_000),
    ]
    expect(deals(rows)).toEqual([
      ['price#1', 'close#1'],
      ['tap-price#1', 'tap-close#1'],
    ])
  })

  it('joins a second copy of the same closing', () => {
    const rows = [
      note('a', '2026-01-15', 'closed', 1_150_000_000),
      note('b', '2026-01-16', 'closed', 1_150_000_000),
    ]
    expect(deals(rows)).toEqual([['a#1', 'b#1']])
  })

  it('pairs Nebius’s two series, priced in one 6-K and closed in the next, never across', () => {
    const priced = parseForeignReport(text('nebius-6-k-2026-08-20-pricing'), '2026-08-20').raises
    const closed = parseForeignReport(text('nebius-6-k-2026-08-24-closing'), '2026-08-24').raises
    const rows = [
      ...priced.map((r, i) => ({ ...row('p', r), id: `p#${i + 1}` })),
      ...closed.map((r, i) => ({ ...row('c', r), id: `c#${i + 1}` })),
    ]
    expect(deals(rows).map((d) => d.sort())).toEqual([
      ['c#1', 'p#1'],
      ['c#2', 'p#2'],
    ])
  })
})

describe('preferred and loans', () => {
  it('keeps Alphabet’s Series A and Series B apart: two series sold the same day, same size', () => {
    const series = (acc: string, letter: string) =>
      row(acc, {
        instrument: 'mandatory-convertible',
        event: 'priced',
        date: '2026-06-02',
        amount: 8_375_000_000,
        coupon: 6.25,
        label: `6.25% Series ${letter} mandatory convertible preferred stock`,
      })
    expect(deals([series('a', 'A'), series('b', 'B')])).toHaveLength(2)
  })

  it('joins one loan reported twice, not two facilities of the same size', () => {
    const loan = (acc: string, label: string, date = '2026-05-15') =>
      row(acc, { instrument: 'loan', event: 'signed', date, amount: 3_100_000_000, label })
    expect(
      deals([
        loan('a', 'delayed draw term loan facility'),
        loan('b', 'delayed draw term loan facility', '2026-05-20'),
      ]),
    ).toHaveLength(1)
    expect(
      deals([loan('a', 'delayed draw term loan facility'), loan('b', 'revolving credit facility')]),
    ).toHaveLength(2)
  })
})

describe('what is not new money', () => {
  it('leaves an accordion out of a loan’s size (Core Scientific, March 2026)', () => {
    const read = parseCurrentReport(text('core-scientific-accordion-2026-03-04'), '2026-03-06')
    expect(read.raises).toEqual([
      expect.objectContaining({ instrument: 'loan', amount: 500_000_000, date: '2026-03-04' }),
    ])
  })

  it('reads the new facility past a recital of the old one, on its own day', () => {
    const read = parseCurrentReport(text('synthetic-loan-recital'), '2026-09-28')
    expect(read.raises).toEqual([
      expect.objectContaining({
        instrument: 'loan',
        event: 'signed',
        date: '2026-09-24',
        amount: 1_200_000_000,
        label: 'delayed draw term loan facility',
      }),
    ])
  })

  it('says a quarter’s statements restating old convertibles are not a raise (Nebius, May 2026)', () => {
    const read = parseForeignReport(text('nebius-6-k-2026-05-20-quarterly'), '2026-05-20')
    expect(read.verdict).toBe('not-a-raise')
    expect(read.raises).toEqual([])
  })

  it('skips the recital even where the statements are read as a current report', () => {
    const body = text('nebius-6-k-2026-05-20-quarterly')
    const notes = body.slice(body.indexOf('Convertible notes issued in September 2025'))
    expect(parseCurrentReport(notes, '2026-05-20').raises).toEqual([])
  })
})

describe('the raises view', () => {
  const src = (accession_no: string, filed: string) => ({
    cik: CIK,
    accession_no,
    form: '8-K',
    filed,
    raw_key: `credit/raises/${CIK}/${accession_no}.htm`,
    source_url: `https://www.sec.gov/Archives/edgar/data/${CIK}/${accession_no.replace(/-/g, '')}/x.htm`,
  })
  const now = '2026-12-09T00:00:00Z'

  beforeEach(async () => {
    for (const t of [schema.capitalRaises, schema.financingLines, schema.debtTranches]) {
      await db.delete(t)
    }
  })

  const coreweave = async () => (await queryRaises(db)).issuers.find((i) => i.ticker === 'CRWV')!

  it('counts a sale agreed and then closed once, with both filings', async () => {
    const signing = parseCurrentReport(text('synthetic-placement-signing'), '2026-03-03').raises
    const closing = parseCurrentReport(text('synthetic-placement-closing'), '2026-03-17').raises
    await insertRaises(db, src('0000000000-26-000001', '2026-03-03'), signing, now)
    await insertRaises(db, src('0000000000-26-000002', '2026-03-17'), closing, now)

    const crwv = await coreweave()
    expect(crwv.raises).toHaveLength(1)
    expect(crwv.raises[0]).toMatchObject({ event: 'closed', closed_on: '2026-03-16' })
    expect(crwv.raises[0]!.filings.map((f) => [f.event, f.accession_no])).toEqual([
      ['signed', '0000000000-26-000001'],
      ['closed', '0000000000-26-000002'],
    ])
    expect(crwv.totals.raised_usd).toBe(500_000_000)
    // Both rows are kept, each with its own filing.
    expect(await db.select().from(schema.capitalRaises)).toHaveLength(2)
  })

  it('removes the rows a re-read no longer states, and only those', async () => {
    const quarterly: RaiseTerms = {
      ...parseCurrentReport(text('synthetic-placement-closing'), '2026-03-17').raises[0]!,
    }
    await insertRaises(db, src('0000000000-26-000003', '2026-05-20'), [quarterly], now)
    await insertRaises(db, src('0000000000-26-000004', '2026-03-17'), [quarterly], now)
    await insertRaises(db, src('0000000000-26-000003', '2026-05-20'), [], now)
    const left = await db.select().from(schema.capitalRaises)
    expect(left.map((r) => r.accession_no)).toEqual(['0000000000-26-000004'])
  })

  it('flags a period whose raises read exceed the cash-flow statement', async () => {
    const big: RaiseTerms = {
      ...parseCurrentReport(text('synthetic-placement-closing'), '2026-03-17').raises[0]!,
      amount: 2_000_000_000,
    }
    await insertRaises(db, src('0000000000-26-000005', '2026-03-17'), [big], now)
    await db.insert(schema.financingLines).values({
      id: 'line-1',
      cik: CIK,
      ticker: 'CRWV',
      accession_no: '0001769628-26-000500',
      form: '10-Q',
      filed: '2026-05-10',
      element: 'ProceedsFromIssuanceOfCommonStock',
      label: 'Proceeds from issuance of common stock',
      bucket: 'equity',
      atm: false,
      period_end: '2026-03-31',
      months: 3,
      value: 400_000_000,
      raw_key: 'x',
      source_url: 'https://www.sec.gov/x',
      fetched_at: now,
    })
    const [span] = (await coreweave()).financing
    expect(span).toMatchObject({ unexplained: -1_600_000_000, flag: 'over', flagged: true })
    const gaps = (await queryRaises(db)).gaps.map((g) => g.id)
    expect(gaps).toContain('overcounted')
    expect(gaps).not.toContain('unexplained')
  })

  it('still flags a shortfall', async () => {
    await db.insert(schema.financingLines).values({
      id: 'line-2',
      cik: CIK,
      ticker: 'CRWV',
      accession_no: '0001769628-26-000501',
      form: '10-Q',
      filed: '2026-05-10',
      element: 'ProceedsFromIssuanceOfDebt',
      label: 'Proceeds from issuance of debt',
      bucket: 'debt',
      atm: false,
      period_end: '2026-03-31',
      months: 3,
      value: 1_000_000_000,
      raw_key: 'x',
      source_url: 'https://www.sec.gov/x',
      fetched_at: now,
    })
    const [span] = (await coreweave()).financing
    expect(span).toMatchObject({ flag: 'short', flagged: true })
  })
})

describe('straight notes already stored', () => {
  beforeEach(async () => {
    await db.delete(schema.debtTranches)
    await db.delete(schema.debtOfferings)
    await db.insert(schema.debtOfferings).values({
      id: 'release',
      cik: CIK,
      ticker: 'CRWV',
      issuer: 'CoreWeave',
      accession_no: '0001769628-26-000300',
      form: '8-K',
      filed: '2026-06-02',
      trade_date: '2026-06-01',
      settlement_date: '2026-06-05',
      basis: 'pricing-release',
      scope: 'tracked',
      moodys: null,
      moodys_outlook: null,
      sp: null,
      sp_outlook: null,
      fitch: null,
      fitch_outlook: null,
      rating_notch: null,
      ratings_text: null,
      raw_key: 'x',
      first_seen_at: '2026-06-02T00:00:00Z',
      source_url: 'https://www.sec.gov/x',
      fetched_at: '2026-06-02T00:00:00Z',
    })
    await db.insert(schema.debtTranches).values({
      id: 'release#1',
      offering_id: 'release',
      cik: CIK,
      ticker: 'CRWV',
      trade_date: '2026-06-01',
      label: '9.000% notes due 2031',
      currency: 'USD',
      principal: 1_750_000_000,
      maturity: '2031-06-01',
      maturity_precision: 'day',
      tenor_years: 5,
      coupon: 9,
      rate_type: 'fixed',
      price_to_public: null,
      benchmark: null,
      benchmark_kind: null,
      benchmark_yield: null,
      spread_bp: null,
      yield: null,
      spread_basis: null,
      check: 'unchecked',
      cusip: null,
      quote: 'x',
      source_url: 'https://www.sec.gov/x',
      fetched_at: '2026-06-02T00:00:00Z',
    })
  })

  const note = { coupon: 9, maturity: '2031-06-01', currency: 'USD', principal: 1_750_000_000 }

  it('finds the closing of notes a release priced', async () => {
    expect(await sameDeal(db, CIK, '2026-06-05', note)).toBe(true)
  })

  it('keeps a tap of the same notes inside 45 days, and euro notes of the same coupon, apart', async () => {
    expect(await sameDeal(db, CIK, '2026-06-20', { ...note, principal: 500_000_000 })).toBe(false)
    expect(await sameDeal(db, CIK, '2026-06-05', { ...note, currency: 'EUR' })).toBe(false)
  })
})
