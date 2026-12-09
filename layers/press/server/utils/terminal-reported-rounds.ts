// The funding rounds the press reported for each private lab: the `funding` figures the judge
// read as fact (basis `reported`), at each headline's earliest copy, grouped into rounds. A
// headline joins the open round of its lab and currency whose median amount is within
// ROUND_FACTOR of its own and whose newest report is at most ROUND_GAP_DAYS older; of two, the
// closer amount. Otherwise it opens a round. A round needs MIN_REPORTS distinct headlines: one
// outlet's figure alone is counted in `singles`, not listed. Nothing here is fitted to a lab.
//
// No filing confirms any of it. A private lab files no Form D under its own name, so every
// round is `confirmed: false`, served beside the filed raises (/api/credit/raises) and in
// /api/reported, never added to either. The valuation is the median the same headlines state.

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

/** Pure: the rounds the headlines report, newest first, and how many single reports were left out. */
export function roundsOf(headlines: readonly StoredHeadline[]): {
  rounds: ReportedRound[]
  singles: number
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
  const rounds: ReportedRound[] = []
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
    rounds.push({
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
      first: listed(first),
      latest: listed(latest),
    })
  }
  rounds.sort(
    (a, b) => b.first_reported.localeCompare(a.first_reported) || a.lab.localeCompare(b.lab),
  )
  return { rounds, singles }
}

/**
 * The rounds as of now, reading only the funding and valuation figures and their headlines'
 * copies: the raises payload (credit) serves them beside the filed raises.
 */
export async function queryReportedRounds(
  db: PipelineDb,
): Promise<{ rounds: ReportedRound[]; singles: number }> {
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
  return roundsOf(joinFigures(figures, articles).headlines)
}
