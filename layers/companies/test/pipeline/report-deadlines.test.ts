import { describe, expect, it } from 'vitest'

import { missedDeadlineAlerts } from '../../server/pipeline/filing-floors'
import {
  federalHolidays,
  nextBusinessDay,
  nextPeriodEnd,
  parseReportDeadlines,
} from '../../server/pipeline/parsers/sec/report-deadlines'

const URL = 'https://data.sec.gov/submissions/CIK0001045810.json'
const WHITELIST = new Map([['NVDA', '0001045810']])

type Filing = [form: string, reportDate: string, filingDate: string]

function doc(filings: Filing[], category = 'Large accelerated filer', fiscalYearEnd = '0131') {
  return JSON.stringify({
    cik: '0001045810',
    name: 'NVIDIA CORP',
    category,
    fiscalYearEnd,
    filings: {
      recent: {
        accessionNumber: filings.map((_, i) => `0001045810-26-${String(100 - i).padStart(6, '0')}`),
        form: filings.map((f) => f[0]),
        reportDate: filings.map((f) => f[1]),
        filingDate: filings.map((f) => f[2]),
      },
    },
  })
}

const at = (fetched_at: string, text: string) =>
  parseReportDeadlines(text, WHITELIST, { source_url: URL, fetched_at }).map(
    ({ source_url: _u, fetched_at: _f, cik: _c, name: _n, filer_category: _k, ...r }) => r,
  )

// NVIDIA's feed on 2026-12-04: Q2's 10-Q filed, Q3 (ended Sunday 2026-10-25) not.
const NVDA: Filing[] = [
  ['8-K', '2026-11-17', '2026-11-17'],
  ['10-Q', '2026-07-26', '2026-08-26'],
  ['10-Q', '2026-04-26', '2026-05-20'],
  ['10-K', '2026-01-25', '2026-02-25'],
]

describe('report deadlines', () => {
  it('place the next period: month ends, last weekday of the month, nearest weekday', () => {
    expect(nextPeriodEnd('2026-09-30', 3)).toBe('2026-12-31')
    expect(nextPeriodEnd('2026-02-28', 3)).toBe('2026-05-31')
    expect(nextPeriodEnd('2026-03-31', 12)).toBe('2027-03-31')
    // NVIDIA: the last Sunday of the month, so Q4 FY2027 is a 14-week quarter.
    expect(nextPeriodEnd('2026-07-26', 3)).toBe('2026-10-25')
    expect(nextPeriodEnd('2026-10-25', 3)).toBe('2027-01-31')
    // 2025-09-27 is both the last Saturday of September and the one nearest its
    // end; the rules part in December (12-27 or 2026-01-03) and the later wins.
    expect(nextPeriodEnd('2025-09-27', 3)).toBe('2026-01-03')
    expect(nextPeriodEnd('2026-10-15', 3)).toBeNull()
  })

  it('move a deadline past weekends and observed federal holidays', () => {
    const h = federalHolidays(2026)
    for (const day of ['2026-07-03', '2026-10-12', '2026-11-26', '2026-12-25', '2026-02-16']) {
      expect(h.has(day), day).toBe(true)
    }
    expect(nextBusinessDay('2026-10-10')).toBe('2026-10-13')
    expect(nextBusinessDay('2026-12-04')).toBe('2026-12-04')
    // New Year's Day 2028 is a Saturday, observed Friday 2027-12-31.
    expect(nextBusinessDay('2027-12-31')).toBe('2028-01-03')
  })

  it('turn NVIDIA’s Q3 10-Q overdue the morning after its deadline', () => {
    const text = doc(NVDA)
    expect(at('2026-12-04T20:00:00.000Z', text)).toEqual([
      {
        form: '10-Q',
        period_end: '2026-07-26',
        due_date: '2026-09-04',
        notice_accession: null,
        extended_due_date: null,
        filed_accession: '0001045810-26-000099',
        filed_date: '2026-08-26',
        status: 'filed',
      },
      {
        form: '10-Q',
        period_end: '2026-10-25',
        due_date: '2026-12-04',
        notice_accession: null,
        extended_due_date: null,
        filed_accession: null,
        filed_date: null,
        status: 'due',
      },
    ])
    expect(at('2026-12-05T11:00:00.000Z', text)[1]!.status).toBe('overdue')
  })

  it('extend the deadline on an NT notice, and go overdue again past it', () => {
    const text = doc([['NT 10-Q', '2026-10-25', '2026-12-07'], ...NVDA])
    const [, next] = at('2026-12-08T15:00:00.000Z', text)
    expect(next).toMatchObject({
      status: 'extended',
      notice_accession: '0001045810-26-000100',
      due_date: '2026-12-04',
      extended_due_date: '2026-12-09',
    })
    expect(at('2026-12-10T11:00:00.000Z', text)[1]!.status).toBe('overdue')
  })

  it('roll to a 10-K at the fiscal year end and mark a report past its extension filed_late', () => {
    // Due 12-04, extended to 12-09 by the NT 10-Q, filed 2027-02-25.
    const text = doc(
      [['10-Q', '2026-10-25', '2027-02-25'], ['NT 10-Q', '2026-10-25', '2026-12-07'], ...NVDA],
      'Large accelerated filer',
    )
    const [latest, next] = at('2027-02-26T15:00:00.000Z', text)
    expect(latest).toMatchObject({ status: 'filed_late', extended_due_date: '2026-12-09' })
    expect(next).toMatchObject({ form: '10-K', period_end: '2027-01-31', due_date: '2027-04-01' })
  })

  it('give a non-accelerated filer 45 and 90 days, and nothing for an unknown category', () => {
    const spcx = (category: string) =>
      at('2026-12-04T15:00:00.000Z', doc([['10-Q', '2026-09-30', '2026-10-22']], category, '1231'))
    expect(spcx('Non-accelerated filer').map((r) => [r.form, r.due_date])).toEqual([
      ['10-Q', '2026-11-16'],
      ['10-K', '2027-03-31'],
    ])
    expect(spcx('')).toEqual([])
    expect(spcx('Something new')).toEqual([])
  })
})

describe('missed-deadline floor', () => {
  const change = (
    n: number,
    after: Record<string, unknown>,
    before: Record<string, unknown> | null,
  ) =>
    ChangeRow.parse({
      id: `change-${n}`,
      entity_key: `report_deadline:0001045810:10-Q:2026-10-25`,
      entity_type: 'report_deadline',
      provider: 'other',
      change_type: before ? 'modified' : 'added',
      before_hash: before ? contentHash(before) : null,
      after_hash: contentHash(after),
      before_json: before ? JSON.stringify(before) : null,
      after_json: JSON.stringify(after),
      detected_at: '2026-12-05T11:30:00.000Z',
      source_url: URL,
      fetched_at: '2026-12-05T11:30:00.000Z',
    })
  const [, due] = parseReportDeadlines(doc(NVDA), WHITELIST, {
    source_url: URL,
    fetched_at: '2026-12-04T20:00:00.000Z',
  })
  const { source_url: _u, fetched_at: _f, ...row } = due!
  const overdue = { ...row, status: 'overdue' }

  it('pages once, when a deadline turns overdue', () => {
    const alerts = missedDeadlineAlerts([
      change(1, overdue, row),
      change(2, overdue, overdue),
      change(3, overdue, null),
      change(4, row, null),
    ])
    expect(alerts.map((a) => [a.severity, a.change_ids])).toEqual([
      ['critical', '["change-1"]'],
      ['critical', '["change-3"]'],
    ])
    expect(alerts[0]!.headline).toBe(
      'NVIDIA CORP missed its 10-Q deadline: quarter ended Oct 25, 2026, due Dec 4, 2026',
    )
    expect(alerts[0]!.explanation).toContain('No NT 10-Q is on file either')
    // Same deadline, same id: a re-read never pages twice.
    expect(alerts[0]!.id).toBe(alerts[1]!.id)
  })

  it('alerts on a report first seen filed late, but not after an overdue alert', () => {
    const late = (filings: Filing[]) => {
      const [latest] = parseReportDeadlines(doc(filings), WHITELIST, {
        source_url: URL,
        fetched_at: '2026-12-09T15:00:00.000Z',
      })
      const { source_url: _u2, fetched_at: _f2, ...rest } = latest!
      return rest
    }
    const silent = late([['10-Q', '2026-10-25', '2026-12-08'], ...NVDA])
    const noticed = late([
      ['10-Q', '2026-10-25', '2026-12-09'],
      ['NT 10-Q', '2026-10-25', '2026-12-07'],
      ...NVDA,
    ])
    expect(noticed.status).toBe('filed')
    const lateAfterNotice = late([
      ['10-Q', '2026-10-25', '2026-12-10'],
      ['NT 10-Q', '2026-10-25', '2026-12-07'],
      ...NVDA,
    ])
    const alerts = missedDeadlineAlerts([
      change(10, silent, null),
      change(11, lateAfterNotice, { ...lateAfterNotice, status: 'extended' }),
      change(12, silent, overdue),
    ])
    expect(alerts.map((a) => [a.severity, a.headline])).toEqual([
      [
        'critical',
        'NVIDIA CORP filed its 10-Q late: quarter ended Oct 25, 2026, due Dec 4, 2026, filed Dec 8, 2026',
      ],
      [
        'notable',
        'NVIDIA CORP filed its 10-Q late: quarter ended Oct 25, 2026, due Dec 9, 2026, filed Dec 10, 2026',
      ],
    ])
    expect(alerts[0]!.explanation).toContain('No NT 10-Q was filed for it.')
  })
})
