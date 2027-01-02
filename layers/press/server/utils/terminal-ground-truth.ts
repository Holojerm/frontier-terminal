// The ground-truth payload (/ground-truth): each press report of a lab's
// revenue against the figure the lab's own filing printed later, with the
// error and how many days the report came before the filing. Beside it, two
// more checks against filings, each in its own file: press reports of a
// deal's size (terminal-ground-truth-deals.ts) and the capex guidance an
// earnings release prints (terminal-ground-truth-guidance.ts). Then the alert
// track record's totals.
//
// A report is scored only against a figure that was not yet filed when it was
// published, and only when the headline names its period: a year, a month, a
// quarter or half by number ("Q3", "first half"), or nine months, the year from
// its date when it names none. Only such a report can miss. A quarter no filing
// prints is one filed period minus another with the same start (nine months
// minus six), public from the later filing.
//
// A headline that names no period is never scored. Within TOLERANCE_PCT of a
// figure not yet filed it is `near`: its amount chose the figure, so it could not
// have missed, and it is shown apart from the score. Further off it is open. A
// headline that says only the kind of period ("quarterly") is held to figures of
// that kind; when the latest period of that kind is printed only inside a longer
// one, it is a mismatch: shown, never given an error, and never scored.
//
// `found_at` is kept beside `published_at` because the two differ for a
// headline read back from GDELT's archive: the press had it before the filing
// and our store did not.

import { and, gt, inArray, isNotNull, isNull, lte, or } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import { dayStamp } from '#layers/core/shared/utils/terminal-format'
import { DEAL_WORDS } from '../pipeline/reported/figures'
import { filedKind, revenuePeriod, type RevenuePeriodKind } from '../pipeline/reported/periods'

/** Open reports listed. */
export const OPEN_LIMIT = 50

const dayOf = (iso: string) => iso.slice(0, 10)
const utc = (day: string) => Date.parse(`${day}T00:00:00Z`)
const daysBetween = (from: string, to: string) => Math.round((utc(to) - utc(from)) / DAY_MS)
const dayAfter = (day: string) => new Date(utc(day) + DAY_MS).toISOString().slice(0, 10)
const lastOfMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate()
const pad = (n: number) => String(n).padStart(2, '0')
const spanKey = (s: { start: string; end: string }) => `${s.start}|${s.end}`

/** 2025-01-01..2025-12-31 -> 2025; a quarter, half or nine months by name; anything else as its dates. */
export function spanLabel(start: string, end: string): string {
  const [y, m, d] = start.split('-').map(Number) as [number, number, number]
  const [ey, em, ed] = end.split('-').map(Number) as [number, number, number]
  if (y === ey && d === 1 && ed === lastOfMonth(ey, em)) {
    const months = em - m + 1
    if (months === 12) return String(y)
    if (months === 3 && (m - 1) % 3 === 0) return `Q${(m - 1) / 3 + 1} ${y}`
    if (months === 6 && m === 1) return `First half of ${y}`
    if (months === 6 && m === 7) return `Second half of ${y}`
    if (months === 9 && m === 1) return `First nine months of ${y}`
  }
  return `${dayStamp(start)} to ${dayStamp(end)}`
}

/** The calendar span a headline's period names: 2025, 2026-Q3, 2026-10. */
export function statedSpan(period: string): { start: string; end: string } | null {
  const m = /^(\d{4})(?:-Q([1-4])|-(\d{2}))?$/.exec(period)
  if (!m) return null
  const year = Number(m[1])
  const [from, to] = m[2]
    ? [Number(m[2]) * 3 - 2, Number(m[2]) * 3]
    : m[3]
      ? [Number(m[3]), Number(m[3])]
      : [1, 12]
  return {
    start: `${year}-${pad(from)}-01`,
    end: `${year}-${pad(to)}-${pad(lastOfMonth(year, to))}`,
  }
}

/**
 * Each period at the filing that first printed it, then the periods no filing
 * prints that two of those give by subtraction. `rows` is every filed row,
 * superseded ones included, since the first filing of a period is one of them.
 */
export function filedFigures(rows: readonly RevenuePeriod[]): GroundTruthFiled[] {
  const first = new Map<string, RevenuePeriod>()
  for (const row of rows) {
    const held = first.get(spanKey(row))
    if (
      !held ||
      row.filed < held.filed ||
      (row.filed === held.filed && row.accession_no < held.accession_no)
    ) {
      first.set(spanKey(row), row)
    }
  }
  const stated: GroundTruthFiled[] = [...first.values()].map((p) => ({
    start: p.start,
    end: p.end,
    days: p.days,
    label: spanLabel(p.start, p.end),
    val: p.val,
    first_filed: p.filed,
    form: p.form,
    accession_no: p.accession_no,
    filing_url: p.filing_url,
    unaudited: p.unaudited,
    derived_from: null,
    source_url: p.source_url,
    fetched_at: p.fetched_at,
  }))

  const derived = new Map<string, GroundTruthFiled>()
  for (const short of stated) {
    for (const long of stated) {
      if (short.start !== long.start || short.end >= long.end) continue
      const start = dayAfter(short.end)
      const val = long.val - short.val
      const key = spanKey({ start, end: long.end })
      if (val <= 0 || first.has(key)) continue
      // Public once both are: the later of the two filings.
      const later = short.first_filed > long.first_filed ? short : long
      const held = derived.get(key)
      if (held && held.first_filed <= later.first_filed) continue
      derived.set(key, {
        start,
        end: long.end,
        days: daysBetween(start, long.end) + 1,
        label: spanLabel(start, long.end),
        val,
        first_filed: later.first_filed,
        form: later.form,
        accession_no: later.accession_no,
        filing_url: later.filing_url,
        unaudited: short.unaudited || long.unaudited,
        derived_from: [long, short].map(({ start, end, val, filing_url }) => ({
          start,
          end,
          val,
          filing_url,
        })),
        source_url: later.source_url,
        fetched_at: later.fetched_at,
      })
    }
  }
  return [...stated, ...derived.values()]
}

const SPAN_MONTHS: Partial<Record<RevenuePeriodKind, number>> = {
  quarter: 3,
  half: 6,
  'nine-month': 9,
  annual: 12,
}

/**
 * The calendar period a headline that names no year most likely means: the latest
 * of its kind (the `ordinal`th of the year, when it says) that was over by `day`,
 * in `year` when one is named. "Q2" on 2026-08-15 is Q2 2026.
 */
export function latestSpan(
  kind: RevenuePeriodKind,
  ordinal: number | null,
  day: string,
  year: number | null,
): { start: string; end: string } | null {
  const months = SPAN_MONTHS[kind]
  if (!months) return null
  const count = 12 / months >= 2 ? 12 / months : 1
  const newest = year ?? Number(day.slice(0, 4))
  for (let y = newest; y >= (year ?? newest - 1); y--) {
    for (let k = count; k >= 1; k--) {
      if (ordinal && k !== ordinal) continue
      const from = (k - 1) * months + 1
      const to = from + months - 1
      const end = `${y}-${pad(to)}-${pad(lastOfMonth(y, to))}`
      if (end < day) return { start: `${y}-${pad(from)}-01`, end }
    }
  }
  return null
}

const errorPct = (amount: number, filed: number) => ((amount - filed) / filed) * 100

function nearest(
  amount: number,
  figures: readonly GroundTruthFiled[],
): { filed: GroundTruthFiled; error: number } | null {
  let best: { filed: GroundTruthFiled; error: number } | null = null
  for (const filed of figures) {
    const error = errorPct(amount, filed.val)
    if (!best || Math.abs(error) < Math.abs(best.error)) best = { filed, error }
  }
  return best
}

export interface Scored {
  report: GroundTruthReport
  /** The filed figure a matched or missed report was scored against. */
  filed: GroundTruthFiled | null
}

/** One revenue headline against a lab's filed figures. */
export function scoreReport(h: StoredHeadline, figures: readonly GroundTruthFiled[]): Scored {
  const day = dayOf(h.published_at)
  const { kind, ordinal } = revenuePeriod(h)
  const base = {
    lab: h.lab,
    amount: h.amount,
    amount_text: h.amount_text,
    period: h.period,
    period_kind: kind,
    title: h.title,
    outlet: h.outlet,
    url: h.url,
    published_at: h.published_at,
    found_at: h.found_at,
    outlets: h.outlets,
    source_url: h.source_url,
    fetched_at: h.fetched_at,
  }
  const compared = (filed: GroundTruthFiled) => ({
    filed_label: filed.label,
    filed_val: filed.val,
    error_pct: errorPct(h.amount, filed.val),
  })
  const unscored = (
    state: 'restated' | 'open',
    filed: GroundTruthFiled | null,
    matched_by: GroundTruthReport['matched_by'] = null,
  ): Scored => ({
    report: {
      ...base,
      state,
      matched_by,
      ...(filed ? compared(filed) : { filed_label: null, filed_val: null, error_pct: null }),
      lead_days: null,
      held_before_filing: null,
    },
    filed: null,
  })
  const mismatch = (filed: GroundTruthFiled | null): Scored => ({
    report: {
      ...base,
      state: 'mismatch',
      matched_by: null,
      filed_label: filed?.label ?? null,
      filed_val: filed?.val ?? null,
      error_pct: null,
      lead_days: null,
      held_before_filing: null,
    },
    filed: null,
  })
  const scored = (filed: GroundTruthFiled): Scored => {
    const { error_pct } = compared(filed)
    return {
      report: {
        ...base,
        state: Math.abs(error_pct) <= TOLERANCE_PCT ? 'matched' : 'missed',
        matched_by: 'stated',
        ...compared(filed),
        lead_days: daysBetween(day, filed.first_filed),
        held_before_filing: dayOf(h.found_at) < filed.first_filed,
      },
      filed,
    }
  }
  const near = (filed: GroundTruthFiled): Scored => ({
    report: {
      ...base,
      state: 'near',
      matched_by: 'nearest',
      ...compared(filed),
      lead_days: null,
      held_before_filing: null,
    },
    filed: null,
  })
  const exactOf = (target: { start: string; end: string }) =>
    figures.find((f) => spanKey(f) === spanKey(target))
  // No filing prints that period: name the shortest one that holds it (a half-year for a quarter).
  const unprinted = (target: { start: string; end: string }): Scored => {
    const holding = figures
      .filter((f) => f.start <= target.start && f.end >= target.end)
      .sort((a, b) => a.days - b.days)[0]
    return holding ? mismatch(holding) : unscored('open', null)
  }

  // No filing prints a run rate: a month's revenue scaled to a year.
  if (kind === 'run-rate') return mismatch(null)

  const span = h.period ? statedSpan(h.period) : null
  const spanKind = span ? filedKind(daysBetween(span.start, span.end) + 1) : null
  if (span && (kind === null || kind === spanKind)) {
    const target = exactOf(span)
    if (!target) return unscored('open', null)
    return target.first_filed <= day ? unscored('restated', target, 'stated') : scored(target)
  }
  const year = span ? Number(h.period!.slice(0, 4)) : null
  // "Q3", "first half", "nine months": one period of the year, the latest over by its day.
  if ((kind && ordinal) || kind === 'nine-month') {
    const target = latestSpan(kind, ordinal, day, year)
    if (!target) return unscored('open', null)
    const exact = exactOf(target)
    if (!exact) return unprinted(target)
    return exact.first_filed <= day ? unscored('restated', exact, 'stated') : scored(exact)
  }

  // No period named. A headline that says its kind is compared only with filed figures of
  // that kind; one that names a year as well ("quarterly revenue in 2026"), in that year.
  const pool = kind
    ? figures.filter(
        (f) => filedKind(f.days) === kind && (!span || Number(f.end.slice(0, 4)) === year),
      )
    : figures
  const within = (n: { error: number } | null) => n !== null && Math.abs(n.error) <= TOLERANCE_PCT
  // A figure already filed can only be repeated. One not yet filed, for a period already over, is near.
  const filedBy = nearest(
    h.amount,
    pool.filter((f) => f.first_filed <= day),
  )
  const pending = nearest(
    h.amount,
    pool.filter((f) => f.first_filed > day && f.end < day),
  )
  if (
    filedBy &&
    within(filedBy) &&
    (!pending || Math.abs(filedBy.error) <= Math.abs(pending.error))
  ) {
    return unscored('restated', filedBy.filed, 'nearest')
  }
  if (pending && within(pending)) return near(pending.filed)
  // Outside the tolerance, a figure that names no period has nothing to be compared with.
  if (!kind) return unscored('open', null)
  // One that names only its kind is shown beside the latest period of that kind, unscored.
  const target = latestSpan(kind, null, day, year)
  if (!target) return unscored('open', null)
  const exact = exactOf(target)
  return exact ? unscored('open', exact) : unprinted(target)
}

/** Scored reports grouped by the filed figure, newest filing first. */
export function resolutionsOf(lab: LabId, scored: readonly Scored[]): GroundTruthResolution[] {
  const groups = new Map<string, { filed: GroundTruthFiled; reports: GroundTruthReport[] }>()
  for (const s of scored) {
    if (!s.filed) continue
    const group = groups.get(spanKey(s.filed)) ?? { filed: s.filed, reports: [] }
    group.reports.push(s.report)
    groups.set(spanKey(s.filed), group)
  }
  return [...groups.values()]
    .map(({ filed, reports }) => {
      reports.sort(
        (a, b) => a.published_at.localeCompare(b.published_at) || a.url.localeCompare(b.url),
      )
      const amounts = reports.map((r) => r.amount)
      const median = middle(amounts)
      return {
        lab,
        filed,
        reports,
        lead_days: reports[0]!.lead_days!,
        median,
        low: Math.min(...amounts),
        high: Math.max(...amounts),
        error_pct: errorPct(median, filed.val),
        held: reports.filter((r) => r.held_before_filing).length,
      }
    })
    .sort(
      (a, b) =>
        b.filed.first_filed.localeCompare(a.filed.first_filed) ||
        b.filed.end.localeCompare(a.filed.end) ||
        a.filed.days - b.filed.days,
    )
}

const METRIC_ORDER: readonly ReportedMetric[] = [
  'revenue',
  'revenue_run_rate',
  'valuation',
  'funding',
  'funding_total',
]

/** Reported figures nothing filed can score, one row per lab, figure and currency. */
export function waitingOf(
  headlines: readonly StoredHeadline[],
  filers: ReadonlySet<LabId>,
): GroundTruthWaiting[] {
  const groups = new Map<string, StoredHeadline[]>()
  for (const h of headlines) {
    if (h.basis !== 'reported') continue
    if (h.metric === 'revenue' && h.currency === 'USD' && filers.has(h.lab)) continue
    const key = `${h.lab}|${h.metric}|${h.currency}`
    groups.set(key, [...(groups.get(key) ?? []), h])
  }
  return [...groups.values()]
    .map((group): GroundTruthWaiting => {
      const { found_at: _found, ...latest } = group.reduce((a, b) =>
        b.published_at > a.published_at ? b : a,
      )
      return {
        lab: latest.lab,
        metric: latest.metric,
        currency: latest.currency,
        reports: group.length,
        latest: latest satisfies ReportedHeadline,
        reason:
          latest.metric === 'revenue' && latest.currency === 'USD' ? 'no-filing' : 'not-in-filings',
      }
    })
    .sort(
      (a, b) =>
        a.lab.localeCompare(b.lab) ||
        METRIC_ORDER.indexOf(a.metric) - METRIC_ORDER.indexOf(b.metric) ||
        a.currency.localeCompare(b.currency),
    )
}

export function tallyOf(
  resolutions: readonly GroundTruthResolution[],
  restated: number,
  open: number,
  mismatched = 0,
  near = 0,
): GroundTruthTally {
  const reports = resolutions.flatMap((r) => r.reports)
  return {
    periods: resolutions.length,
    reports: reports.length,
    missed: reports.filter((r) => r.state === 'missed').length,
    median_abs_error_pct: reports.length
      ? middle(reports.map((r) => Math.abs(r.error_pct!)))
      : null,
    median_lead_days: resolutions.length ? middle(resolutions.map((r) => r.lead_days)) : null,
    held: reports.filter((r) => r.held_before_filing).length,
    restated,
    open,
    mismatched,
    near,
  }
}

/**
 * The press's funding rounds held to the preferred-stock sales the labs' own filings state
 * (scoreRounds), with the headline URLs of every round a sale was found for. `filers` are the
 * labs that file for themselves: any other lab's round is unfiled.
 */
export function roundCheck(
  headlines: readonly StoredHeadline[],
  sales: readonly FiledEquitySale[],
  filers: readonly LabId[],
): { payload: GroundTruthRounds; urls: Set<string> } {
  const { rounds, members } = roundsOf(headlines)
  const scored = scoreRounds(rounds, sales, TOLERANCE_PCT)
  const urls = new Set<string>()
  scored.forEach((r, i) => {
    if (r.filed) for (const u of members[i]!) urls.add(u)
  })
  const checked = scored.filter((r) => r.filed !== null)
  const graded = checked.filter((r) => r.filed!.state !== 'restated')
  const count = (state: NonNullable<ReportedRound['filed']>['state']) =>
    checked.filter((r) => r.filed!.state === state).length
  return {
    payload: {
      checked,
      tally: {
        rounds: scored.length,
        checked: checked.length,
        confirmed: count('confirmed'),
        differs: count('differs'),
        restated: count('restated'),
        unfiled: scored.filter((r) => !filers.includes(r.lab)).length,
        median_abs_error_pct: graded.length
          ? middle(graded.map((r) => Math.abs(r.filed!.error_pct)))
          : null,
      },
    },
    urls,
  }
}

const usdRevenue = (lab: LabId) => (h: StoredHeadline) =>
  h.lab === lab && h.metric === 'revenue' && h.basis === 'reported' && h.currency === 'USD'

/**
 * What the press says about periods a lab has not filed: its revenue reports
 * that name a period no filing prints, grouped by that period, and how its
 * earlier reports did once a filing settled them. A report counts only when
 * the period it names was over when it ran; one that names no period can't be
 * tied to an unfiled one and is counted apart. `headlines` are the lab's
 * reported USD revenue figures; `rows` every filed row, superseded included.
 */
export function pressEarlyRead(
  lab: LabId,
  headlines: readonly StoredHeadline[],
  rows: readonly RevenuePeriod[],
): PressEarlyRead {
  const figures = filedFigures(rows)
  const scored = headlines.map((h) => scoreReport(h, figures))
  const groups = new Map<string, StoredHeadline[]>()
  let unplaced = 0
  headlines.forEach((h, i) => {
    const state = scored[i]!.report.state
    if (state !== 'open' && state !== 'mismatch') return
    const span = h.period ? statedSpan(h.period) : null
    if (!span) {
      unplaced++
      return
    }
    if (span.end >= dayOf(h.published_at)) return
    groups.set(h.period!, [...(groups.get(h.period!) ?? []), h])
  })
  const periods = [...groups].map(([period, group]): PressEarlyPeriod => {
    const span = statedSpan(period)!
    const amounts = group.map((h) => h.amount)
    const median = middle(amounts)
    const yearEarlier = statedSpan(`${Number(period.slice(0, 4)) - 1}${period.slice(4)}`)!
    const base = figures.find((f) => spanKey(f) === spanKey(yearEarlier))
    const latest = group.reduce((a, b) => (b.published_at > a.published_at ? b : a))
    return {
      label: spanLabel(span.start, span.end),
      ...span,
      reports: group.length,
      median,
      low: Math.min(...amounts),
      high: Math.max(...amounts),
      implied_growth: base && base.val > 0 ? median / base.val - 1 : null,
      base: base ? { label: base.label, value: base.val, filing_url: base.filing_url } : null,
      latest: {
        title: latest.title,
        outlet: latest.outlet,
        url: latest.url,
        published_at: latest.published_at,
        source_url: latest.source_url,
        fetched_at: latest.fetched_at,
      },
    }
  })
  periods.sort((a, b) => b.end.localeCompare(a.end) || a.start.localeCompare(b.start))
  const tally = tallyOf(resolutionsOf(lab, scored), 0, 0)
  return {
    periods,
    unplaced,
    record: {
      periods: tally.periods,
      reports: tally.reports,
      median_abs_error_pct: tally.median_abs_error_pct,
      median_lead_days: tally.median_lead_days,
    },
  }
}

/** The early read for one lab; null unless the lab files its own revenue. */
export async function queryPressEarlyRead(
  db: PipelineDb,
  ctx: QueryContext,
  lab: LabId,
): Promise<PressEarlyRead | null> {
  const [revenue, stored] = await Promise.all([
    queryRevenue(db, ctx),
    storedHeadlines(db, ctx.at, lab),
  ])
  const issuer = revenue.providers.find((p) => p.provider === lab && p.disclosure === 'issuer')
  if (!issuer) return null
  return pressEarlyRead(lab, stored.headlines.filter(usdRevenue(lab)), [
    ...issuer.periods,
    ...issuer.superseded,
  ])
}

/** The supplier passages that name a lab as a customer or investee, as stored at `at`. */
export async function dealPassages(db: PipelineDb, at: string | null): Promise<DealPassage[]> {
  const p = tables.supplierPassages
  const rows = await db
    .select({
      ticker: p.ticker,
      company: p.company_name,
      relation: p.relation,
      lab: p.counterparty_lab,
      figures: p.figures,
      form: p.form,
      filed: p.filed,
      accession_no: p.accession_no,
      source_url: p.source_url,
      fetched_at: p.fetched_at,
    })
    .from(p)
    .where(
      and(
        isNotNull(p.counterparty_lab),
        inArray(p.relation, ['customer', 'investment']),
        at ? lte(p.first_seen_at, at) : undefined,
        at ? or(isNull(p.ended_at), gt(p.ended_at, at)) : isNull(p.ended_at),
      ),
    )
  return rows.map((r) => ({
    ...r,
    lab: r.lab as LabId,
    figures: JSON.parse(r.figures) as DealPassage['figures'],
  }))
}

/** What the ground truth reads that no lab narrows. */
async function groundTruthInputs(db: PipelineDb, ctx: QueryContext) {
  const [revenue, record, facts, prospectus, passages, owed, sales] = await Promise.all([
    queryRevenue(db, ctx),
    queryTrackRecord(db, ctx),
    filedFactsAt(db, ctx.at),
    queryProspectus(db, ctx),
    dealPassages(db, ctx.at),
    // A point-in-time payload can't rewind a second reading; it reports today's.
    db
      .select({ title_key: tables.reportedReviews.title_key })
      .from(tables.reportedReviews)
      .where(isNull(tables.reportedReviews.deals_at)),
    labEquitySales(db, ctx.at),
  ])
  const guidance = await queryGuidance(db, ctx.at, facts, TOLERANCE_PCT)
  return { revenue, record, facts, prospectus, passages, owed, sales, guidance }
}

/** The site-wide ground truth and each lab's, their shared reads made once. */
export async function queryGroundTruths(
  db: PipelineDb,
  ctx: QueryContext,
): Promise<{ all: GroundTruthData; labs: Record<LabId, GroundTruthData> }> {
  const inputs = await groundTruthInputs(db, ctx)
  const all = await queryGroundTruth(db, ctx, undefined, inputs)
  const labs = {} as Record<LabId, GroundTruthData>
  for (const lab of LABS) labs[lab] = await queryGroundTruth(db, ctx, lab, inputs)
  return { all, labs }
}

/**
 * With `lab`, every list and tally is that lab's alone, filtered before the
 * lists are cut to their limits. Guidance (hyperscaler capex) and the alert
 * totals stay site-wide, since neither is about one lab.
 */
export async function queryGroundTruth(
  db: PipelineDb,
  ctx: QueryContext,
  lab?: LabId,
  inputs?: Awaited<ReturnType<typeof groundTruthInputs>>,
): Promise<GroundTruthData> {
  if (ctx.at) ctx.notes.method.add(EXPOSURE_METHOD)
  const [stored, shared] = await Promise.all([
    storedHeadlines(db, ctx.at, lab),
    inputs ?? groundTruthInputs(db, ctx),
  ])
  const { revenue, record, facts, prospectus, passages, owed, sales, guidance } = shared

  const aggregates = aggregatesOf(prospectus.issuers)
  const deals = scoreDeals(stored.deals, {
    facts,
    aggregates,
    passages,
    tolerance_pct: TOLERANCE_PCT,
  })
  const labeled = stored.deals.map((d) => d.judged_at).sort()

  // Only a lab that files for itself: a parent's consolidated revenue isn't the lab's.
  const issuers = revenue.providers.filter(
    (p) => p.disclosure === 'issuer' && (!lab || p.provider === lab),
  )
  const filers = new Set(issuers.map((p) => p.provider))

  const resolutions: GroundTruthResolution[] = []
  const open: GroundTruthReport[] = []
  const near: GroundTruthReport[] = []
  let restated = 0
  let mismatched = 0
  for (const issuer of issuers) {
    const figures = filedFigures([...issuer.periods, ...issuer.superseded])
    const scored = stored.headlines
      .filter(usdRevenue(issuer.provider))
      .map((h) => scoreReport(h, figures))
    resolutions.push(...resolutionsOf(issuer.provider, scored))
    open.push(
      ...scored
        .filter((s) => s.report.state === 'open' || s.report.state === 'mismatch')
        .map((s) => s.report),
    )
    near.push(...scored.filter((s) => s.report.state === 'near').map((s) => s.report))
    restated += scored.filter((s) => s.report.state === 'restated').length
    mismatched += scored.filter((s) => s.report.state === 'mismatch').length
  }
  resolutions.sort((a, b) => b.filed.first_filed.localeCompare(a.filed.first_filed))
  open.sort((a, b) => b.published_at.localeCompare(a.published_at))
  near.sort((a, b) => b.published_at.localeCompare(a.published_at))

  const rounds = roundCheck(
    stored.headlines,
    sales,
    issuers.map((p) => p.provider),
  )

  const found = stored.headlines.map((h) => h.found_at).sort()
  return {
    tolerance_pct: TOLERANCE_PCT,
    deals: {
      // Every scored report, so the page can list the hits its scorecard counts.
      reports: dealRows(deals),
      tally: dealTally(deals),
      measures: dealMeasures(),
      // A headline waiting for its deal reading has no lab yet, so one lab's view counts none.
      unread: lab
        ? 0
        : owed.filter((r) => DEAL_WORDS.test(stored.titles.get(r.title_key) ?? '')).length,
      first_labeled_at: labeled[0] ?? null,
    },
    guidance,
    rounds: rounds.payload,
    resolutions,
    open: open.slice(0, OPEN_LIMIT),
    // Every one, so a reader can count what the score leaves out.
    near,
    // A funding headline in a round a filing was found for is scored there, not waiting.
    waiting: waitingOf(
      stored.headlines.filter((h) => !rounds.urls.has(h.url)),
      filers,
    ),
    tally: tallyOf(resolutions, restated, open.length - mismatched, mismatched, near.length),
    first_stored_at: found[0] ?? null,
    alerts: {
      from: record.from,
      window_days: record.window_days,
      rated: record.rows.length,
      window_open: record.window_open,
      press: record.press,
      newsroom: record.newsroom,
    },
    as_of: ctx.as_of,
    computed_at: ctx.now().toISOString(),
  }
}
