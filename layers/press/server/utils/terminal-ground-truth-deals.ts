// The deal half of the ground-truth payload: each press headline that states
// the size of a deal between a lab and another company, against the figure
// that company filed.
//
// A headline's deal size and a filed figure are often different measures, so
// the first step is a fixed table (DEAL_MEASURES): which filed figure answers
// which kind of deal, and whether the two can be compared at all. A backlog
// balance falls as the contract is delivered, so it never scores a contract's
// headline value. A report with no comparable filed figure is `unsettled`,
// with the reason. Nothing here is fitted to the headlines.
//
// What can be compared is scored like revenue (terminal-ground-truth.ts): only
// against a figure not yet filed on the day of the report, within TOLERANCE_PCT,
// and of the same date: a balance from the quarter after the report, or the
// prospectus on file that day, never a later amendment. A stake's value, one
// funding round against a total, and a figure other than one already filed and
// unchanged are other measures, never misses.
//
// Only a report whose date picks its filed figure is scored, since only it can
// miss. Where the amount picks it instead (a quarter that had ended before the
// report, or a total whose filer dates its last change before the report:
// Measure.stoodFrom), a report within tolerance is `near`, shown and never scored,
// and one outside it is open or another measure.
//
// A supplier whose filings the dependencies page reads (SUPPLIER_FILERS) is held to
// the dollar figures its passages state for the same lab (scoreSupplier). A passage
// carries the newest filing that states it, not the first, so a supplier's figure
// never scores a report: a report made after that filing repeats it.

import { FILER_NAMES, filingUrl, type StoredFact } from '../../../companies/server/exposure/series'
import { nameKey, SUPPLIER_FILERS } from '../../../companies/server/suppliers/filers'

/** Deal reports listed. The tally counts all of them. */
export const DEAL_LIMIT = 100

const dayOf = (iso: string) => iso.slice(0, 10)
const utc = (day: string) => Date.parse(`${day}T00:00:00Z`)
const daysBetween = (from: string, to: string) => Math.round((utc(to) - utc(from)) / DAY_MS)

/** The names a headline uses for a filer we read, lower case. Anything else is a company we don't read. */
const FILER_ALIASES: Readonly<Record<string, ExposureTicker>> = {
  amazon: 'AMZN',
  'amazon.com': 'AMZN',
  aws: 'AMZN',
  'amazon web services': 'AMZN',
  microsoft: 'MSFT',
  azure: 'MSFT',
  'microsoft azure': 'MSFT',
  google: 'GOOGL',
  alphabet: 'GOOGL',
  'google cloud': 'GOOGL',
  meta: 'META',
  'meta platforms': 'META',
  oracle: 'ORCL',
  'oracle cloud': 'ORCL',
  'amazon aws': 'AMZN',
  amzn: 'AMZN',
  msft: 'MSFT',
  googl: 'GOOGL',
  goog: 'GOOGL',
  orcl: 'ORCL',
}

/** A headline's name for a company, as a lookup key: no "(TICKER)", no legal-form words. */
const companyKey = (name: string) => nameKey(name.replace(/\([^)]*\)/g, ' '))

/** The filer a headline's counterparty is ("Amazon.com, Inc. (AMZN)" → AMZN), or null. */
export function filerOf(counterparty: string | null): ExposureTicker | null {
  return counterparty ? (FILER_ALIASES[companyKey(counterparty)] ?? null) : null
}

/** Names a headline uses for a supplier filer that its company name doesn't give. */
const SUPPLIER_ALIASES: Readonly<Record<string, string>> = {
  riot: 'RIOT',
  'cerebras systems': 'CBRS',
  'taiwan semiconductor': 'TSM',
  'taiwan semiconductor manufacturing': 'TSM',
  'advanced micro devices': 'AMD',
  'cipher digital': 'CIFR',
  cipher: 'CIFR',
  supermicro: 'SMCI',
  'super micro computer': 'SMCI',
  hpe: 'HPE',
}

const SUPPLIER_BY_NAME: ReadonlyMap<string, (typeof SUPPLIER_FILERS)[number]> = new Map([
  ...SUPPLIER_FILERS.flatMap((f) => [
    [nameKey(f.company), f] as const,
    [f.ticker.toLowerCase(), f] as const,
  ]),
  ...Object.entries(SUPPLIER_ALIASES).map(
    ([name, ticker]) => [name, SUPPLIER_FILERS.find((f) => f.ticker === ticker)!] as const,
  ),
])

/** The supplier filer a headline's counterparty is ("NVIDIA Corporation (NVDA)" → NVDA), or null. */
export function supplierOf(counterparty: string | null) {
  if (!counterparty) return null
  return SUPPLIER_BY_NAME.get(companyKey(counterparty)) ?? null
}

/**
 * A supplier's passage that names a lab, with the dollar figures it states.
 * `filed` is the newest filing that states it (the reader restamps a passage a
 * later filing repeats), so it bounds the first filing from above only.
 */
export interface DealPassage {
  ticker: string
  company: string
  relation: string
  lab: LabId
  figures: readonly { value: number; unit: string; meaning: string }[]
  form: string
  filed: string
  accession_no: string | null
  source_url: string
  fetched_at: string
}

/** The passage relation that states each kind of deal, from the supplier's side. */
const SUPPLIER_RELATION: Readonly<Partial<Record<DealMetric, string>>> = {
  commitment: 'customer',
  investment: 'investment',
}

interface Measure {
  lab: LabId
  /** Null: the lab's own prospectus. */
  ticker: ExposureTicker | null
  metric: DealMetric
  label: string
  /** added: the amount a deal added in one quarter. total: a balance that is the whole amount. */
  compares: 'added' | 'total' | null
  why: string | null
  /** The filed facts it reads. Absent for the prospectus, whose figures arrive as `aggregates`. */
  concept?: string
  member?: string
  /**
   * For a total: the first day after the last change the filer's own words
   * date, with those words. The first balance is then the figure on every day
   * from it until that balance, however late the balance was first filed.
   */
  stoodFrom?: { day: string; quote: string; source_url: string }
}

const ANTHROPIC = 'amzn:AnthropicMember'
const OPENAI_AT_MSFT = 'msft:OpenAIGlobalLlcMember'

export const DEAL_MEASURES: readonly Measure[] = [
  {
    lab: 'anthropic',
    ticker: 'AMZN',
    metric: 'commitment',
    label: 'Commitment Anthropic added to Amazon’s backlog',
    compares: 'added',
    why: null,
    concept: 'amzn:RevenueRemainingPerformanceObligationAmountPeriodIncreaseDecrease',
    member: ANTHROPIC,
  },
  {
    lab: 'anthropic',
    ticker: 'AMZN',
    metric: 'financing',
    label: 'Financing Amazon makes available to Anthropic, maximum',
    compares: 'total',
    why: null,
    concept: 'us-gaap:LineOfCreditFacilityMaximumBorrowingCapacity',
    member: ANTHROPIC,
  },
  {
    lab: 'anthropic',
    ticker: 'AMZN',
    metric: 'investment',
    label: 'Anthropic shares Amazon holds, and its gains on them',
    compares: null,
    why: 'Amazon files the Anthropic shares it holds and its gains on them. It files no dollar amount invested.',
  },
  {
    lab: 'openai',
    ticker: 'AMZN',
    metric: 'commitment',
    label: 'Amazon’s backlog from OpenAI',
    compares: null,
    why: 'Amazon files the backlog left on its OpenAI contract at each quarter end. That falls as Amazon delivers, so it isn’t the contract’s headline value.',
  },
  {
    lab: 'openai',
    ticker: 'MSFT',
    metric: 'investment',
    label: 'Microsoft’s total funding commitment to OpenAI',
    compares: 'total',
    why: null,
    concept: 'msft:EquityMethodInvestmentsTotalFundingCommitments',
    member: OPENAI_AT_MSFT,
    // The 10-Q that first files the $13B total names no phase after January
    // 2023's, as the FY2023 and FY2024 10-Ks do. The month is
    // all it gives, so the total stands from the first day after it.
    stoodFrom: {
      day: '2023-02-01',
      quote: 'In January 2023 we announced the third phase of our OpenAI strategic partnership.',
      source_url:
        'https://www.sec.gov/Archives/edgar/data/789019/000095017024118967/msft-20240930.htm',
    },
  },
  {
    lab: 'anthropic',
    ticker: null,
    metric: 'commitment_total',
    label: 'Anthropic’s aggregate obligations',
    compares: 'total',
    why: null,
  },
]

/** What a deal of each kind is called in a reason. */
const DEAL_NOUN: Readonly<Record<DealMetric, string>> = {
  commitment: 'contract',
  investment: 'investment',
  financing: 'financing',
  commitment_total: 'commitment',
}

const filerName = (m: Measure) => (m.ticker ? FILER_NAMES[m.ticker] : labName(m.lab))

export const dealMeasures = (): GroundTruthDealMeasure[] =>
  DEAL_MEASURES.map((m) => ({
    lab: m.lab,
    filer: filerName(m),
    metric: m.metric,
    label: m.label,
    compares: m.compares,
    why: m.why,
    stood_from: m.stoodFrom ?? null,
  }))

/**
 * One filing of a lab's prospectus and the aggregate obligations it states:
 * null when it states none (Anthropic's first S-1 gives only an interim total).
 */
export interface FiledAggregate {
  lab: LabId
  value: number | null
  filed: string
  form: string
  accession_no: string
  filing_url: string
  source_url: string
  fetched_at: string
}

type FilingRef = Pick<
  CommitmentView,
  'filed' | 'form' | 'accession_no' | 'filing_url' | 'source_url' | 'fetched_at'
>

/**
 * Pure: every filing of each lab's prospectus, oldest first, with the aggregate
 * obligations it states. A filing appears when the issuer lists it or a schedule
 * of it is stored, so the filing current on any day is known even when it states no aggregate.
 */
export function aggregatesOf(
  issuers: readonly {
    provider: LabId
    filings?: readonly FilingRef[]
    commitments: readonly (FilingRef & Pick<CommitmentView, 'schedule' | 'lines'>)[]
  }[],
): FiledAggregate[] {
  return issuers.flatMap((issuer) => {
    const byFiling = new Map<string, FiledAggregate>()
    const add = (f: FilingRef, value: number | null) => {
      const held = byFiling.get(f.accession_no)
      if (held && (held.value !== null || value === null)) return
      byFiling.set(f.accession_no, {
        lab: issuer.provider,
        value,
        filed: f.filed,
        form: f.form,
        accession_no: f.accession_no,
        filing_url: f.filing_url,
        source_url: f.source_url,
        fetched_at: f.fetched_at,
      })
    }
    for (const f of issuer.filings ?? []) add(f, null)
    for (const c of issuer.commitments) {
      add(c, c.schedule === 'obligations_aggregate' && c.lines[0] ? c.lines[0].total : null)
    }
    return [...byFiling.values()].sort(
      (a, b) => a.filed.localeCompare(b.filed) || a.accession_no.localeCompare(b.accession_no),
    )
  })
}

/** A filed figure with the period it covers: `start` is null for a balance. */
type Figure = GroundTruthDealFiled & { start: string | null; end: string }

const quarterLabel = (start: string, end: string) => {
  const month = Number(end.slice(5, 7))
  const days = daysBetween(start, end) + 1
  return days >= 80 && days <= 100 && month % 3 === 0
    ? `Q${month / 3} ${end.slice(0, 4)}`
    : `${start} to ${end}`
}

/** Each period of a measure at the filing that first printed it. */
export function measureFigures(m: Measure, facts: readonly StoredFact[]): Figure[] {
  if (!m.ticker || !m.concept || !m.member) return []
  const first = new Map<string, StoredFact>()
  for (const f of facts) {
    if (f.ticker !== m.ticker || f.concept !== m.concept || f.unit !== 'USD') continue
    if (!f.dims.split(';').some((d) => d.endsWith(`=${m.member}`))) continue
    const key = `${f.start ?? ''}|${f.end}`
    const held = first.get(key)
    if (
      !held ||
      f.filed < held.filed ||
      (f.filed === held.filed && f.accession_no < held.accession_no)
    ) {
      first.set(key, f)
    }
  }
  return [...first.values()].map((f) => ({
    filer: FILER_NAMES[m.ticker!],
    ticker: m.ticker,
    label: m.label,
    period: f.start ? quarterLabel(f.start, f.end) : `at ${f.end}`,
    value: f.value,
    first_filed: f.filed,
    form: f.form,
    accession_no: f.accession_no,
    filing_url: filingUrl(f.cik, f.accession_no),
    source_url: f.source_url,
    fetched_at: f.fetched_at,
    start: f.start,
    end: f.end,
  }))
}

function aggregateFigure(m: Measure, a: FiledAggregate & { value: number }): Figure {
  return {
    filer: filerName(m),
    ticker: null,
    label: m.label,
    period: `filed ${a.filed}`,
    value: a.value,
    first_filed: a.filed,
    form: a.form,
    accession_no: a.accession_no,
    filing_url: a.filing_url,
    source_url: a.source_url,
    fetched_at: a.fetched_at,
    // An undated aggregate speaks as of its filing.
    start: null,
    end: a.filed,
  }
}

const errorPct = (amount: number, filed: number) => ((amount - filed) / filed) * 100

function nearest(amount: number, figures: readonly Figure[]): Figure | null {
  let best: Figure | null = null
  for (const f of figures) {
    if (!best || Math.abs(errorPct(amount, f.value)) < Math.abs(errorPct(amount, best.value))) {
      best = f
    }
  }
  return best
}

/**
 * A balance is held only to reports from the quarter before it: one dated
 * later is another day's figure, and a deal reported then may be one part of it.
 */
export const BALANCE_WINDOW_DAYS = 92

// A stake is valued at the lab's latest price, so its value is never an amount
// put in or committed. A headline that says the stake was bought gives the price
// paid, and "high stakes" is no stake. One funding round is one part of a total commitment.
const STAKE = /\bstakes?\b/i
const HIGH_STAKES = /\bhigh[- ]stakes\b/gi
const BOUGHT =
  /\b(?:buys|bought|acquires|acquired|takes|took|invests|invested|purchases|purchased)\b/i
const ROUND = /\bround\b/i

/** An investment headline that gives what a stake is worth. */
const stakeValue = (deal: Pick<StoredDeal, 'metric' | 'title'>): boolean =>
  deal.metric === 'investment' &&
  STAKE.test(deal.title.replace(HIGH_STAKES, '')) &&
  !BOUGHT.test(deal.title)

/**
 * The quarter's figure a contract report is held to, among figures not public
 * on its day: the quarter the report was published in (`dated`), else the
 * nearest quarter that had ended and wasn't filed yet, when within tolerance.
 * Only the first can miss; the amount chose the second.
 */
function pendingQuarter(
  amount: number,
  day: string,
  figures: readonly Figure[],
  tolerance: number,
): { figure: Figure; dated: boolean } | null {
  const later = figures.filter((f) => f.first_filed > day)
  const current = later.find((f) => f.start !== null && f.start <= day && day <= f.end)
  if (current) return { figure: current, dated: true }
  const ended = nearest(
    amount,
    later.filter((f) => f.end < day),
  )
  return ended && Math.abs(errorPct(amount, ended.value)) <= tolerance
    ? { figure: ended, dated: false }
    : null
}

export interface DealContext {
  facts: readonly StoredFact[]
  aggregates: readonly FiledAggregate[]
  /** Supplier passages that name a lab. Absent: no supplier's filings are read. */
  passages?: readonly DealPassage[]
  tolerance_pct: number
}

function unsettledWhy(
  deal: StoredDeal,
  ticker: ExposureTicker | null,
  measure: Measure | undefined,
  supplier: boolean,
): { reason: DealUnsettledReason; why: string } | null {
  if (deal.currency !== 'USD') {
    return {
      reason: 'different-measure',
      why: 'The headline states euros. The filings we read state dollars.',
    }
  }
  if (stakeValue(deal)) {
    return {
      reason: 'different-measure',
      why: 'The headline gives what a stake is worth, not an amount put in or committed.',
    }
  }
  if (deal.metric === 'commitment_total') {
    return measure
      ? null
      : {
          reason: 'not-filed',
          why: `${labName(deal.lab)} hasn’t filed its obligations with the SEC.`,
        }
  }
  if (supplier) return null
  if (!ticker) {
    return { reason: 'no-filer', why: `We don’t read ${deal.counterparty}’s filings.` }
  }
  if (measure) {
    if (!measure.compares) return { reason: 'different-measure', why: measure.why! }
    if (measure.compares === 'total' && ROUND.test(deal.title)) {
      return {
        reason: 'different-measure',
        why: `The headline gives one funding round. ${FILER_NAMES[ticker]} files the total.`,
      }
    }
    return null
  }
  return {
    reason: 'not-filed',
    why: `${FILER_NAMES[ticker]}’s filings state no ${DEAL_NOUN[deal.metric]} figure that names ${labName(deal.lab)}.`,
  }
}

type Base = Omit<GroundTruthDeal, 'state'>
const strip = ({ start: _start, end: _end, ...filed }: Figure): GroundTruthDealFiled => filed

function scored(deal: StoredDeal, base: Base, target: Figure, tolerance: number): GroundTruthDeal {
  const day = dayOf(deal.published_at)
  const error_pct = errorPct(deal.amount, target.value)
  return {
    ...base,
    state: Math.abs(error_pct) <= tolerance ? 'matched' : 'missed',
    filed: strip(target),
    error_pct,
    lead_days: daysBetween(day, target.first_filed),
    held_before_filing: dayOf(deal.found_at) < target.first_filed,
  }
}

/** Within tolerance of a figure its amount chose: it could not have missed, so it isn't scored. */
const near = (deal: StoredDeal, base: Base, target: Figure): GroundTruthDeal => ({
  ...base,
  state: 'near',
  filed: strip(target),
  error_pct: errorPct(deal.amount, target.value),
})

const unsettled = (base: Base, why: string): GroundTruthDeal => ({
  ...base,
  state: 'unsettled',
  reason: 'different-measure',
  why,
})

/**
 * A lab's own total, against its prospectus. A report made while a filing is
 * on file is checked against that filing alone, never a later amendment: a
 * repeat within tolerance is restated, anything else is another measure. A
 * report before the first filing is scored against that filing, when it came
 * within a quarter.
 */
function scoreProspectus(
  deal: StoredDeal,
  base: Base,
  m: Measure,
  aggregates: readonly FiledAggregate[],
  tolerance: number,
): GroundTruthDeal {
  const day = dayOf(deal.published_at)
  const filings = aggregates.filter((a) => a.lab === m.lab)
  const current = filings.filter((f) => f.filed <= day).at(-1)
  const target = current ?? filings[0]
  if (!target) return { ...base, state: 'open' }
  const lab = labName(m.lab)
  if (!current && daysBetween(day, target.filed) > BALANCE_WINDOW_DAYS) {
    return unsettled(
      base,
      `${lab} first filed its prospectus on ${dayStamp(target.filed)}, more than a quarter after the report.`,
    )
  }
  const which = current ? 'on file that day' : 'filed next'
  if (target.value === null) {
    return {
      ...base,
      state: 'unsettled',
      reason: 'not-filed',
      why: `${lab}’s ${target.form} ${which}, on ${dayStamp(target.filed)}, states no aggregate figure.`,
    }
  }
  const figure = aggregateFigure(m, { ...target, value: target.value })
  if (!current) return scored(deal, base, figure, tolerance)
  const error_pct = errorPct(deal.amount, figure.value)
  if (Math.abs(error_pct) <= tolerance) {
    return { ...base, state: 'restated', filed: strip(figure), error_pct }
  }
  return unsettled(
    base,
    `${lab}’s ${target.form} on file that day states ${compactUsd(figure.value)}, so the headline’s ${deal.amount_text} is another measure.`,
  )
}

/**
 * A balance a filer reports each quarter: a report is held to the first one
 * dated on or after it and not yet filed, within a quarter. When the filer had
 * already published the balance and the next one kept it, nothing was pending,
 * so a report that doesn't repeat it states another measure. The same holds
 * before the first balance, from the day the filer says the total stood.
 */
function scoreBalance(
  deal: StoredDeal,
  base: Base,
  m: Measure,
  figures: readonly Figure[],
  tolerance: number,
): GroundTruthDeal {
  const day = dayOf(deal.published_at)
  const byEnd = (a: Figure, b: Figure) => a.end.localeCompare(b.end)
  const known = figures
    .filter((f) => f.first_filed <= day)
    .sort(byEnd)
    .at(-1)
  const next = figures.filter((f) => f.first_filed > day && f.end >= day).sort(byEnd)[0]
  if (!next) return { ...base, state: 'open' }
  const filer = filerName(m)
  if (known && known.value === next.value) {
    return unsettled(
      base,
      `${filer} had filed ${compactUsd(known.value)} before the report, and its next filing kept it, so the headline’s ${deal.amount_text} is another measure.`,
    )
  }
  const stood = m.stoodFrom
  if (!known && stood && day >= stood.day) {
    return Math.abs(errorPct(deal.amount, next.value)) <= tolerance
      ? near(deal, base, next)
      : unsettled(
          base,
          `${filer}’s filings date the total’s last change before ${dayStamp(stood.day)}, and its first balance is ${compactUsd(next.value)}, so the headline’s ${deal.amount_text} is another measure.`,
        )
  }
  if (daysBetween(day, next.end) > BALANCE_WINDOW_DAYS) {
    return unsettled(
      base,
      `${filer}’s first balance after the report is at ${dayStamp(next.end)}, more than a quarter later.`,
    )
  }
  return scored(deal, base, next, tolerance)
}

/**
 * A report of a deal with a supplier, against the dollar figures the supplier's
 * passages state for the same lab and kind of deal. A figure within tolerance
 * that was filed by the report's day is repeated; one filed later isn't scored,
 * since an earlier filing may have stated it first. Another figure is another
 * contract or measure.
 */
function scoreSupplier(
  deal: StoredDeal,
  base: Base,
  filer: (typeof SUPPLIER_FILERS)[number],
  passages: readonly DealPassage[],
  tolerance: number,
): GroundTruthDeal {
  const relation = SUPPLIER_RELATION[deal.metric]
  const lab = labName(deal.lab)
  const stated = passages
    .filter((p) => p.ticker === filer.ticker && p.lab === deal.lab && p.relation === relation)
    .flatMap((p) => p.figures.filter((f) => f.unit === 'usd').map((f) => ({ p, f })))
  const off = (s: (typeof stated)[number]) => Math.abs(errorPct(deal.amount, s.f.value))
  const best = [...stated].sort((a, b) => off(a) - off(b) || a.p.filed.localeCompare(b.p.filed))[0]
  if (!best) {
    return {
      ...base,
      state: 'unsettled',
      reason: 'not-filed',
      why: `No passage we read in ${filer.company}’s filings gives a dollar ${DEAL_NOUN[deal.metric]} figure for ${lab}.`,
    }
  }
  const { p, f } = best
  const says = `${filer.company}’s ${p.form} of ${dayStamp(p.filed)} states ${compactUsd(f.value)}`
  if (off(best) > tolerance) {
    return unsettled(
      base,
      `${says} (${f.meaning}), so the headline’s ${deal.amount_text} is another contract or measure.`,
    )
  }
  if (dayOf(deal.published_at) < p.filed) {
    return {
      ...base,
      state: 'unsettled',
      reason: 'undated',
      why: `${says}, after the report. An earlier filing may have stated it first, so the report isn’t scored.`,
    }
  }
  const filed: GroundTruthDealFiled = {
    filer: filer.company,
    ticker: filer.ticker,
    label: f.meaning.charAt(0).toUpperCase() + f.meaning.slice(1),
    period: `filed ${p.filed}`,
    value: f.value,
    // The newest filing that states it, which is all a passage keeps.
    first_filed: p.filed,
    form: p.form,
    accession_no: p.accession_no ?? '',
    filing_url: p.accession_no ? filingUrl(filer.cik, p.accession_no) : p.source_url,
    source_url: p.source_url,
    fetched_at: p.fetched_at,
  }
  return { ...base, state: 'restated', filed, error_pct: errorPct(deal.amount, f.value) }
}

/** One deal report against the filed figures. */
export function scoreDeal(deal: StoredDeal, ctx: DealContext): GroundTruthDeal {
  const { judged_at: _judged, basis: _basis, ...row } = deal
  const base: Base = {
    ...row,
    reason: null,
    why: null,
    filed: null,
    error_pct: null,
    lead_days: null,
    held_before_filing: null,
  }
  const ticker = filerOf(deal.counterparty)
  const supplier =
    ticker || deal.metric === 'commitment_total' ? null : supplierOf(deal.counterparty)
  const measure = DEAL_MEASURES.find(
    (m) =>
      m.lab === deal.lab &&
      m.metric === deal.metric &&
      (deal.metric === 'commitment_total' ? m.ticker === null : m.ticker === ticker),
  )
  const why = unsettledWhy(deal, ticker, measure, supplier !== null)
  if (why) return { ...base, state: 'unsettled', ...why }
  if (supplier) {
    return scoreSupplier(deal, base, supplier, ctx.passages ?? [], ctx.tolerance_pct)
  }
  if (!measure?.compares) return { ...base, state: 'unsettled' }
  if (!measure.ticker) {
    return scoreProspectus(deal, base, measure, ctx.aggregates, ctx.tolerance_pct)
  }

  const figures = measureFigures(measure, ctx.facts)
  const day = dayOf(deal.published_at)
  // A figure already filed can only be repeated.
  const repeated = nearest(
    deal.amount,
    figures.filter((f) => f.first_filed <= day),
  )
  if (repeated && Math.abs(errorPct(deal.amount, repeated.value)) <= ctx.tolerance_pct) {
    return {
      ...base,
      state: 'restated',
      filed: strip(repeated),
      error_pct: errorPct(deal.amount, repeated.value),
    }
  }
  if (measure.compares === 'total') {
    return scoreBalance(deal, base, measure, figures, ctx.tolerance_pct)
  }
  const target = pendingQuarter(deal.amount, day, figures, ctx.tolerance_pct)
  if (!target) return { ...base, state: 'open' }
  return target.dated
    ? scored(deal, base, target.figure, ctx.tolerance_pct)
    : near(deal, base, target.figure)
}

export function dealTally(deals: readonly GroundTruthDeal[]): GroundTruthDealTally {
  const scored = deals.filter((d) => d.state === 'matched' || d.state === 'missed')
  const restated = deals.filter((d) => d.state === 'restated')
  const count = (state: GroundTruthDeal['state']) => deals.filter((d) => d.state === state).length
  return {
    reports: deals.length,
    scored: scored.length,
    deals: new Set(scored.map((d) => filedDealKey(d.filed!))).size,
    missed: count('missed'),
    restated: restated.length,
    restated_deals: new Set(restated.map((d) => filedDealKey(d.filed!))).size,
    open: count('open'),
    unsettled: count('unsettled'),
    near: count('near'),
    held: scored.filter((d) => d.held_before_filing).length,
    median_abs_error_pct: scored.length ? middle(scored.map((d) => Math.abs(d.error_pct!))) : null,
  }
}

/**
 * The rows the page lists: every scored report, since the hit rate rests on
 * them, then the newest unscored ones up to DEAL_LIMIT. Newest first.
 */
export function dealRows(deals: readonly GroundTruthDeal[]): GroundTruthDeal[] {
  let unscored = 0
  return deals.filter(
    (d) => d.state === 'matched' || d.state === 'missed' || unscored++ < DEAL_LIMIT,
  )
}

/** Every deal the judge labeled as fact, scored, newest first. */
export function scoreDeals(deals: readonly StoredDeal[], ctx: DealContext): GroundTruthDeal[] {
  return deals
    .filter((d) => d.basis === 'reported')
    .map((d) => scoreDeal(d, ctx))
    .sort((a, b) => b.published_at.localeCompare(a.published_at) || a.url.localeCompare(b.url))
}
