import {
  ReportDeadlineRow,
  type Provenance,
  type ReportDeadlineRow as Deadline,
} from '#layers/core/server/utils/contracts'
import { DAY_MS, utcDay } from '#layers/core/shared/utils/dates'
import { isLateFilingForm, lateReportForm } from './forms'
import { whitelistCikFor, type CikWhitelist } from './whitelist'

// When each whitelisted filer's periodic reports are due, read off its own
// submissions feed: the latest 10-Q, 10-K or 20-F it filed, and the next one it
// owes. A filer that misses a deadline without filing an NT notice leaves no
// form on EDGAR to alert on; this row is how the missed-deadline floor sees it.
//
// Deadlines (Form 10-Q and 10-K General Instructions A, Form 20-F General
// Instruction A(b)): a 10-Q is due 40 days after the quarter for a large
// accelerated or accelerated filer and 45 for any other; a 10-K 60, 75 or 90
// days after the year; a 20-F four months after it. A deadline on a weekend or
// federal holiday moves to the next business day (Exchange Act Rule 0-3). An NT
// notice (Rule 12b-25) adds 5 calendar days for a 10-Q and 15 for a 10-K or 20-F.
//
// The next period end is inferred from the last: a month-end period steps
// three months (twelve for a 20-F filer), and a 52/53-week period (NVIDIA's
// quarters end on the last Sunday of the month) steps to the same weekday's
// position in the month three months on. A period this cannot place, a filer
// category it does not know, or a feed with no periodic report yields no row:
// a guessed deadline would page on a filer that is on time.

interface SubmissionsDoc {
  cik: string
  name: string
  category?: string | null
  fiscalYearEnd?: string | null
  filings: {
    recent: {
      accessionNumber: string[]
      form: string[]
      filingDate: string[]
      reportDate?: string[]
    }
  }
}

type PeriodicForm = Deadline['form']

const toDate = (s: string) => new Date(`${s}T00:00:00Z`)
export const addDays = (s: string, n: number) => utcDay(new Date(toDate(s).getTime() + n * DAY_MS))
const monthEnd = (year: number, month: number) => new Date(Date.UTC(year, month + 1, 0))
const isMonthEnd = (s: string) => addDays(s, 1).endsWith('-01')

function lastWeekdayOf(year: number, month: number, weekday: number): Date {
  const end = monthEnd(year, month)
  return new Date(end.getTime() - ((end.getUTCDay() - weekday + 7) % 7) * DAY_MS)
}

function nearestWeekdayTo(year: number, month: number, weekday: number): Date {
  const end = monthEnd(year, month)
  const back = (end.getUTCDay() - weekday + 7) % 7
  return new Date(end.getTime() + (back <= 3 ? -back : 7 - back) * DAY_MS)
}

/** The period end `months` after `last`, or null when `last` follows no rule this knows. */
export function nextPeriodEnd(last: string, months: number): string | null {
  const d = toDate(last)
  const [year, month, weekday] = [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDay()]
  if (isMonthEnd(last)) return utcDay(monthEnd(year, month + months))
  const candidates: Date[] = []
  if (toDate(addDays(last, 7)).getUTCMonth() !== month) {
    candidates.push(lastWeekdayOf(year, month + months, weekday))
  }
  // "Nearest the month end" can land in the first days of the next month.
  const fiscalMonth = d.getUTCDate() <= 3 ? month - 1 : month
  if (utcDay(nearestWeekdayTo(year, fiscalMonth, weekday)) === last) {
    candidates.push(nearestWeekdayTo(year, fiscalMonth + months, weekday))
  }
  // Where both rules fit the last period they can part on the next: the later
  // end gives the later deadline, so an on-time filer is never called late.
  if (!candidates.length) return null
  return utcDay(new Date(Math.max(...candidates.map((c) => c.getTime()))))
}

/** Same day `n` months on, clamped to the month's end; a month-end stays a month-end. */
function addMonths(s: string, n: number): string {
  const d = toDate(s)
  if (isMonthEnd(s)) return utcDay(monthEnd(d.getUTCFullYear(), d.getUTCMonth() + n))
  const end = monthEnd(d.getUTCFullYear(), d.getUTCMonth() + n)
  return utcDay(
    new Date(
      Math.min(end.getTime(), Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), d.getUTCDate())),
    ),
  )
}

function nthWeekday(year: number, month: number, weekday: number, n: number): string {
  const first = new Date(Date.UTC(year, month, 1))
  return utcDay(
    new Date(Date.UTC(year, month, 1 + ((weekday - first.getUTCDay() + 7) % 7) + 7 * (n - 1))),
  )
}

/** A fixed-date holiday on a Saturday is observed the Friday before, on a Sunday the Monday after. */
function observed(year: number, month: number, day: number): string {
  const d = new Date(Date.UTC(year, month, day))
  const shift = d.getUTCDay() === 6 ? -1 : d.getUTCDay() === 0 ? 1 : 0
  return utcDay(new Date(d.getTime() + shift * DAY_MS))
}

/** The federal holidays EDGAR is closed on (5 U.S.C. 6103), as observed. */
export function federalHolidays(year: number): Set<string> {
  return new Set([
    observed(year, 0, 1),
    nthWeekday(year, 0, 1, 3),
    nthWeekday(year, 1, 1, 3),
    utcDay(lastWeekdayOf(year, 4, 1)),
    observed(year, 5, 19),
    observed(year, 6, 4),
    nthWeekday(year, 8, 1, 1),
    nthWeekday(year, 9, 1, 2),
    observed(year, 10, 11),
    nthWeekday(year, 10, 4, 4),
    observed(year, 11, 25),
    // New Year's Day on a Saturday is observed on the Friday, in the year before.
    observed(year + 1, 0, 1),
  ])
}

export function nextBusinessDay(s: string): string {
  let day = s
  for (;;) {
    const d = toDate(day)
    const weekend = d.getUTCDay() === 0 || d.getUTCDay() === 6
    if (!weekend && !federalHolidays(d.getUTCFullYear()).has(day)) return day
    day = addDays(day, 1)
  }
}

/** Days from the period end to the deadline, by EDGAR's filer category; null when unknown. */
function dueDays(form: PeriodicForm, category: string): number | null {
  const c = category.toLowerCase()
  const tier = c.startsWith('large accelerated')
    ? 'large'
    : c.startsWith('accelerated')
      ? 'accelerated'
      : c.startsWith('non-accelerated')
        ? 'other'
        : null
  if (tier === null) return null
  if (form === '10-Q') return tier === 'other' ? 45 : 40
  if (form === '10-K') return tier === 'large' ? 60 : tier === 'accelerated' ? 75 : 90
  return null
}

function dueDate(form: PeriodicForm, periodEnd: string, category: string): string | null {
  if (form === '20-F') return nextBusinessDay(addMonths(periodEnd, 4))
  const days = dueDays(form, category)
  return days === null ? null : nextBusinessDay(addDays(periodEnd, days))
}

/** Within a week of the fiscal year end ("0131"), either side of the new year. */
function isFiscalYearEnd(periodEnd: string, fiscalYearEnd: string): boolean {
  const d = toDate(periodEnd)
  const month = Number(fiscalYearEnd.slice(0, 2)) - 1
  const day = Number(fiscalYearEnd.slice(2))
  return [-1, 0, 1].some(
    (y) => Math.abs(d.getTime() - Date.UTC(d.getUTCFullYear() + y, month, day)) <= 7 * DAY_MS,
  )
}

/** A deadline has passed once the day after it reaches 06:00 Eastern (11:00 UTC
 * covers daylight time too): EDGAR dates a filing accepted after 5:30 p.m. on
 * the deadline the next business day, which is late. */
const passed = (deadline: string, fetchedAt: string) =>
  fetchedAt >= `${addDays(deadline, 1)}T11:00:00.000Z`

interface Filed {
  accession: string
  form: string
  filingDate: string
  reportDate: string
}

/** The latest periodic report filed and the next one owed, as of `prov.fetched_at`. */
export function parseReportDeadlines(
  text: string,
  whitelist: CikWhitelist,
  prov: Provenance,
): ReportDeadlineRow[] {
  const doc = JSON.parse(text) as SubmissionsDoc
  const cik = String(doc.cik).padStart(10, '0')
  const category = doc.category?.trim() ?? ''
  if (whitelistCikFor([cik], whitelist) === null || !category) return []

  const recent = doc.filings.recent
  const filings: Filed[] = recent.accessionNumber.map((accession, i) => ({
    accession,
    form: recent.form[i] ?? '',
    filingDate: recent.filingDate[i] ?? '',
    reportDate: recent.reportDate?.[i] ?? '',
  }))
  const reports = filings
    .filter((f) => ['10-Q', '10-K', '20-F'].includes(f.form) && f.reportDate)
    .sort((a, b) =>
      a.reportDate !== b.reportDate
        ? b.reportDate.localeCompare(a.reportDate)
        : b.filingDate.localeCompare(a.filingDate),
    )
  const latest = reports[0]
  if (!latest) return []

  // An NT's reportDate is not always the period (Super Micro's NT 10-K for
  // the year to 2024-06-30 reads 2024-08-30): the notice is matched on its form
  // and on being filed after the period ended and before the report.
  const noticeFor = (form: PeriodicForm, periodEnd: string, before: string | null) =>
    filings
      .filter(
        (f) =>
          isLateFilingForm(f.form) &&
          lateReportForm(f.form) === form &&
          f.filingDate > periodEnd &&
          (before === null || f.filingDate <= before),
      )
      .sort((a, b) => a.filingDate.localeCompare(b.filingDate))[0] ?? null

  const row = (
    form: PeriodicForm,
    periodEnd: string,
    filed: Filed | null,
  ): ReportDeadlineRow | null => {
    const due = dueDate(form, periodEnd, category)
    if (due === null) return null
    const notice = noticeFor(form, periodEnd, filed?.filingDate ?? null)
    const extended = notice ? nextBusinessDay(addDays(due, form === '10-Q' ? 5 : 15)) : null
    const deadline = extended ?? due
    const status = filed
      ? filed.filingDate > deadline
        ? 'filed_late'
        : 'filed'
      : passed(deadline, prov.fetched_at)
        ? 'overdue'
        : notice
          ? 'extended'
          : 'due'
    return {
      cik,
      name: doc.name,
      form,
      period_end: periodEnd,
      filer_category: category,
      due_date: due,
      notice_accession: notice?.accession ?? null,
      extended_due_date: extended,
      filed_accession: filed?.accession ?? null,
      filed_date: filed?.filingDate ?? null,
      status,
      ...prov,
    }
  }

  const latestForm = latest.form as PeriodicForm
  const nextEnd = nextPeriodEnd(latest.reportDate, latestForm === '20-F' ? 12 : 3)
  const fye = doc.fiscalYearEnd ?? ''
  const nextForm: PeriodicForm | null =
    latestForm === '20-F'
      ? '20-F'
      : /^\d{4}$/.test(fye) && nextEnd
        ? isFiscalYearEnd(nextEnd, fye)
          ? '10-K'
          : '10-Q'
        : null

  const rows = [
    row(latestForm, latest.reportDate, latest),
    nextEnd && nextForm ? row(nextForm, nextEnd, null) : null,
  ].filter((r): r is ReportDeadlineRow => r !== null)
  return rows.map((r) => ReportDeadlineRow.parse(r))
}
