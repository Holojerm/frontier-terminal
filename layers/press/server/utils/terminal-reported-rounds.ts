// The funding rounds the press reported for each private lab: the `funding` figures the judge
// read as fact (basis `reported`), at each headline's earliest copy, grouped into rounds. A
// headline joins the open round of its lab and currency whose median amount is within
// ROUND_FACTOR of its own and whose newest report is at most ROUND_GAP_DAYS older; of two, the
// closer amount. Otherwise it opens a round. A round needs MIN_REPORTS distinct headlines: one
// outlet's figure alone is counted in `singles`, not listed. Nothing here is fitted to a lab.
//
// A private lab files no Form D under its own name, so its rounds are served unconfirmed,
// beside the filed raises (/api/credit/raises) and in /api/reported, never added to either.
// The valuation is the median the same headlines state.
//
// The one filing that can confirm a round is the lab's own registration statement, whose
// preferred-stock sales (layers/companies/.../prospectus-equity-sales.ts) state each series'
// aggregate price and the months it was sold in. scoreRounds holds each USD round to the
// nearest such sale (amount within ROUND_FACTOR, months within SALE_WINDOW_DAYS of the round's
// reports) and grades it against the ground truth's tolerance. Shares issued on conversion are
// no round. OpenAI, Mistral, DeepSeek and Moonshot file nothing, so theirs stay unconfirmed.

import { and, inArray } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { joinFigures, reportedStamp, standingAt, type StoredHeadline } from './terminal-reported'

/** A headline joins a round whose median is within this factor of its amount. */
export const ROUND_FACTOR = 1.25
/** A round stays open this many days after its newest report. */
export const ROUND_GAP_DAYS = 60
/** Distinct headlines a round needs to be listed. */
export const MIN_REPORTS = 2
/** How far before its first report a headline about talks still counts as the same round. */
export const TALKS_DAYS = 120
/** A filed sale can confirm a round reported up to this many days outside the months it was sold in. */
export const SALE_WINDOW_DAYS = 60

export const reportedRoundsStamp = reportedStamp

const DAY = 86_400_000

const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}

const within = (a: number, b: number, factor: number) => Math.max(a, b) / Math.min(a, b) <= factor

interface Open {
  lab: StoredHeadline['lab']
  currency: StoredHeadline['currency']
  heads: StoredHeadline[]
  amounts: number[]
  last: number
}

/** Without `found_at`: a round's headlines are as the payload lists them. */
const listed = ({ found_at: _found, ...h }: StoredHeadline): ReportedHeadline => h

/**
 * Pure: the rounds the headlines report, newest first, how many single reports were left out,
 * and each round's headline URLs (`members[i]` is `rounds[i]`'s).
 */
export function roundsOf(headlines: readonly StoredHeadline[]): {
  rounds: ReportedRound[]
  singles: number
  members: string[][]
} {
  const funding = headlines
    .filter((h) => h.metric === 'funding' && h.basis === 'reported')
    .sort((a, b) => a.published_at.localeCompare(b.published_at) || a.url.localeCompare(b.url))
  const open: Open[] = []
  for (const h of funding) {
    const at = Date.parse(h.published_at)
    let best: { ratio: number; round: Open } | null = null
    for (const r of open) {
      if (r.lab !== h.lab || r.currency !== h.currency || at - r.last > ROUND_GAP_DAYS * DAY)
        continue
      const m = median(r.amounts)
      const ratio = Math.max(h.amount, m) / Math.min(h.amount, m)
      if (ratio <= ROUND_FACTOR && (!best || ratio < best.ratio)) best = { ratio, round: r }
    }
    if (best) {
      best.round.heads.push(h)
      best.round.amounts.push(h.amount)
      best.round.last = at
    } else {
      open.push({ lab: h.lab, currency: h.currency, heads: [h], amounts: [h.amount], last: at })
    }
  }

  const talks = headlines.filter((h) => h.metric === 'funding' && h.basis === 'sought')
  const valuations = new Map<string, number[]>()
  for (const h of headlines) {
    if (h.metric !== 'valuation' || h.basis !== 'reported') continue
    const key = `${h.url}|${h.lab}|${h.currency}`
    valuations.set(key, [...(valuations.get(key) ?? []), h.amount])
  }

  let singles = 0
  const rounds: { round: ReportedRound; urls: string[] }[] = []
  for (const r of open) {
    const urls = new Set(r.heads.map((h) => h.url))
    if (urls.size < MIN_REPORTS) {
      singles++
      continue
    }
    const amount = median(r.amounts)
    const first = r.heads[0]!
    const latest = r.heads.at(-1)!
    const from = Date.parse(first.published_at) - TALKS_DAYS * DAY
    const talk = talks
      .filter(
        (t) =>
          t.lab === r.lab &&
          t.currency === r.currency &&
          within(t.amount, amount, ROUND_FACTOR) &&
          Date.parse(t.published_at) >= from &&
          t.published_at < first.published_at,
      )
      .sort((a, b) => a.published_at.localeCompare(b.published_at))[0]
    const vals = [...urls].flatMap((u) => valuations.get(`${u}|${r.lab}|${r.currency}`) ?? [])
    const round: ReportedRound = {
      lab: r.lab,
      currency: r.currency,
      amount,
      low: Math.min(...r.amounts),
      high: Math.max(...r.amounts),
      reports: urls.size,
      first_reported: first.published_at,
      last_reported: latest.published_at,
      in_talks_from: talk?.published_at ?? null,
      valuation: vals.length ? median(vals) : null,
      confirmed: false,
      filed: null,
      first: listed(first),
      latest: listed(latest),
    }
    rounds.push({ round, urls: [...urls] })
  }
  rounds.sort(
    (a, b) =>
      b.round.first_reported.localeCompare(a.round.first_reported) ||
      a.round.lab.localeCompare(b.round.lab),
  )
  return { rounds: rounds.map((r) => r.round), singles, members: rounds.map((r) => r.urls) }
}

const dayOf = (iso: string) => iso.slice(0, 10)
const utcDay = (day: string) => Date.parse(`${day}T00:00:00Z`)

/**
 * Pure: each round checked against the filed sale nearest its amount, among the lab's cash
 * sales (never a conversion) whose months fall within SALE_WINDOW_DAYS of the round's reports.
 * Order is kept, so `members` from roundsOf still lines up.
 */
export function scoreRounds(
  rounds: readonly ReportedRound[],
  sales: readonly FiledEquitySale[],
  tolerance_pct: number,
): ReportedRound[] {
  return rounds.map((round) => {
    if (round.currency !== 'USD') return round
    const from = utcDay(dayOf(round.first_reported))
    const to = utcDay(dayOf(round.last_reported))
    let best: { ratio: number; sale: FiledEquitySale } | null = null
    for (const sale of sales) {
      if (sale.lab !== round.lab || sale.kind !== 'sale') continue
      if (utcDay(sale.start) - SALE_WINDOW_DAYS * DAY > to) continue
      if (utcDay(sale.end) + SALE_WINDOW_DAYS * DAY < from) continue
      const ratio = Math.max(round.amount, sale.amount) / Math.min(round.amount, sale.amount)
      if (ratio > ROUND_FACTOR) continue
      // Of two at the same distance, the one a filing stated first, then the shorter months.
      if (
        !best ||
        ratio < best.ratio ||
        (ratio === best.ratio &&
          (sale.first_filed < best.sale.first_filed ||
            (sale.first_filed === best.sale.first_filed &&
              utcDay(sale.end) - utcDay(sale.start) <
                utcDay(best.sale.end) - utcDay(best.sale.start))))
      )
        best = { ratio, sale }
    }
    if (!best) return round
    const { sale } = best
    const error_pct = ((round.amount - sale.amount) / sale.amount) * 100
    const lead_days = Math.round((utcDay(sale.first_filed) - from) / DAY)
    const state =
      lead_days <= 0 ? 'restated' : Math.abs(error_pct) <= tolerance_pct ? 'confirmed' : 'differs'
    return {
      ...round,
      confirmed: state === 'confirmed',
      filed: {
        state,
        error_pct,
        lead_days,
        series: sale.series,
        start: sale.start,
        end: sale.end,
        amount: sale.amount,
        approximate: sale.approximate,
        statement: sale.statement,
        accession_no: sale.accession_no,
        form: sale.form,
        filed: sale.filed,
        first_filed: sale.first_filed,
        filing_url: sale.filing_url,
        source_url: sale.source_url,
        fetched_at: sale.fetched_at,
      },
    }
  })
}

/**
 * The rounds as of now, reading only the funding and valuation figures and their headlines'
 * copies: the raises payload (credit) serves them beside the filed raises.
 */
export async function queryReportedRounds(
  db: PipelineDb,
): Promise<{ rounds: ReportedRound[]; singles: number }> {
  const sales = labEquitySales(db)
  const figures = await db
    .select()
    .from(tables.reportedFigures)
    .where(
      and(
        inArray(tables.reportedFigures.metric, ['funding', 'valuation']),
        inArray(tables.reportedFigures.basis, ['reported', 'sought']),
        standingAt(null),
      ),
    )
  const keys = [...new Set(figures.map((f) => f.title_key))]
  const articles: (typeof tables.reportedArticles.$inferSelect)[] = []
  for (let i = 0; i < keys.length; i += D1_MAX_BOUND_PARAMS) {
    articles.push(
      ...(await db
        .select()
        .from(tables.reportedArticles)
        .where(inArray(tables.reportedArticles.title_key, keys.slice(i, i + D1_MAX_BOUND_PARAMS)))),
    )
  }
  const { rounds, singles } = roundsOf(joinFigures(figures, articles).headlines)
  return { rounds: scoreRounds(rounds, await sales, TOLERANCE_PCT), singles }
}
